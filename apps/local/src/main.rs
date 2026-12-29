#![cfg_attr(all(windows, feature = "desktop"), windows_subsystem = "windows")]

fn main() -> std::io::Result<()> {
    co_growth_local::launch()
}
