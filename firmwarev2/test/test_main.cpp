// Host test entry point and the check machinery the other files use.
#include "harness.h"

namespace test {

int checks = 0;
int failures = 0;
const char* current = "";
uint32_t tolerance = 220;

void begin(const char* name) {
    current = name;
    printf("  %s\n", name);
}

void check(long got, long want, const char* what, int line) {
    checks++;
    if (got != want) {
        failures++;
        printf("  FAIL %s (line %d) %s: got %ld, want %ld\n", current, line, what, got, want);
    }
}

void check_true(bool ok, const char* what, int line) {
    checks++;
    if (!ok) {
        failures++;
        printf("  FAIL %s (line %d) %s\n", current, line, what);
    }
}

void check_str(const std::string& got, const std::string& want, const char* what, int line) {
    checks++;
    if (got != want) {
        failures++;
        printf("  FAIL %s (line %d) %s: got \"%s\", want \"%s\"\n", current, line, what,
               got.c_str(), want.c_str());
    }
}

void set_tolerance(uint32_t us) { tolerance = us; }

void check_near(uint32_t got, uint32_t want, const char* what, int line) {
    checks++;
    const long d = (long)got - (long)want;
    if (d > (long)tolerance || d < -(long)tolerance) {
        failures++;
        printf("  FAIL %s (line %d) %s: got %lu, want %lu +/- %lu\n", current, line, what,
               (unsigned long)got, (unsigned long)want, (unsigned long)tolerance);
    }
}

void summary() {
    printf("\n%d checks, %d failure(s)\n", checks, failures);
}

} // namespace test

int main() {
    printf("N7TD Keyer v2 core tests (fake HAL, keyer_protocol_v2.md)\n");

    test::frame_tests();
    test::token_tests();
    test::dispatch_tests();
    test::timing_tests();
    test::paddle_tests();
    test::queue_tests();
    test::clock_tests();

    test::summary();
    return test::failures == 0 ? 0 : 1;
}
