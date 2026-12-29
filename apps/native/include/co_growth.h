#pragma once
#include <stddef.h>

// Call from a background thread. Returns one on success. The URL contains a
// private one-process fragment: never store it, log it or hand it to a browser.
#define CG_LOCAL_URL_BYTES 192
int cg_local_entry(const char *private_directory, char *output, size_t capacity);
int cg_local_external(const char *url);
