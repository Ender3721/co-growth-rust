//! A repeatable stress run against the shipping schema and page queries.
//! Creates synthetic metadata in one database, no million-file disk fixture.
use super::*;
use std::time::Instant;
use windows_sys::Win32::System::{ProcessStatus::*, Threading::GetCurrentProcess};
fn usage() -> [usize; 3] {
    let mut m = PROCESS_MEMORY_COUNTERS_EX::default();
    let size = std::mem::size_of_val(&m) as u32;
    m.cb = size;
    // SAFETY: the current process pseudo-handle and a full counters buffer.
    assert_ne!(
        unsafe {
            K32GetProcessMemoryInfo(
                GetCurrentProcess(),
                (&mut m as *mut PROCESS_MEMORY_COUNTERS_EX).cast(),
                size,
            )
        },
        0
    );
    [m.PrivateUsage, m.WorkingSetSize, m.PeakPagefileUsage]
}
#[test]
#[ignore = "manual scale check: 1,000,000 synthetic names on disk"]
fn million_entries() {
    let fixture = tempfile::tempdir().unwrap();
    let dir = fixture.path().join("source");
    let cache = fixture.path().join("app");
    fs::create_dir_all(&dir).unwrap();
    fs::create_dir_all(&cache).unwrap();
    let private = fs::canonicalize(&cache).unwrap();
    let root = Root::choose(&dir, &private).unwrap();
    let first = usage();
    let start = Instant::now();
    let report = |what: &str| {
        let m = usage();
        eprintln!("{what}: elapsed={:.3}s private_delta={:.2}MiB ws_delta={:.2}MiB peak_commit_delta={:.2}MiB",
            start.elapsed().as_secs_f64(),(m[0] as f64-first[0] as f64)/1048576.,
            (m[1] as f64-first[1] as f64)/1048576.,(m[2] as f64-first[2] as f64)/1048576.);
    };
    let mut c = Catalog::open(&cache, &private, Some(root)).unwrap();
    c.set_mode("paused").unwrap();
    let mut last = 1;
    for i in 0..1000 {
        let tx = c.db.unchecked_transaction().unwrap();
        last = c
            .put(
                TOP,
                &Entry {
                    folder: true,
                    name: format!("group-{i:04}"),
                    size: 0,
                    fid: i + 1,
                    created: 133249919999999999,
                    written: 133249919999999999,
                },
                None,
            )
            .unwrap()
            .0;
        for j in 0..1000 {
            let prefix = if j % 4 == 0 { "资料" } else { "sample" };
            let file = Entry {
                name: format!("{prefix}-{i:03}-{j:04}.txt"),
                folder: false,
                fid: 10000 + 1000 * i + j,
                size: 4000,
                created: 133249919999999999,
                written: 133249919999999999,
            };
            c.put(last, &file, None).unwrap();
        }
        tx.commit().unwrap();
        if i == 99 {
            report("100k")
        }
    }
    c.db.execute_batch("PRAGMA cat.wal_checkpoint(TRUNCATE);INSERT INTO done SELECT id FROM cat.items WHERE kind=0;").unwrap();
    assert_eq!(c.stats().unwrap().0, 1001000);
    report("1m");
    eprintln!(
        "database={:.2}MiB",
        fs::metadata(cache.join("catalog.sqlite3")).unwrap().len() as f64 / 1048576.
    );
    for (query, n, expected) in [
        ("", 500, 80),
        ("missing needle", 5, 0),
        ("sample-999-0999", 5, 1),
    ] {
        let mut ms = Vec::new();
        for _ in 0..n {
            let t = Instant::now();
            let page = c.page(last, 0, query).unwrap();
            ms.push(t.elapsed().as_secs_f64() * 1000.);
            assert_eq!(page["rows"].as_array().unwrap().len(), expected);
        }
        ms.sort_by(f64::total_cmp);
        eprintln!(
            "query={query:?} n={n} median={:.3}ms p95={:.3}ms",
            ms[n / 2],
            ms[(n * 95 - 1) / 100]
        );
    }
    report("search");
    let t = Instant::now();
    c.clear().unwrap();
    eprintln!("clear={:.3}s", t.elapsed().as_secs_f64());
    assert_eq!(c.stats().unwrap().0, 0);
    report("cleared");
}
