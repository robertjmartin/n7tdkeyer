# Host tests: core/ + fake HAL, no hardware and no AVR toolchain.
#   make            build and run
#   make -s         same, without echoing the compile
CXX      ?= g++
CXXFLAGS ?= -std=c++11 -O1 -g -Wall -Wextra
CPPFLAGS := -I.. -I.

BIN := test_keyer
SRC := test_main.cpp test_frame.cpp test_tokens.cpp test_dispatch.cpp \
       test_timing.cpp test_paddle.cpp test_queue.cpp test_clock.cpp fake_hal.cpp \
       ../core/frame.cpp ../core/morse.cpp ../core/queue.cpp ../core/keyer.cpp \
       ../core/events.cpp ../core/dispatch.cpp ../core/link.cpp
HDR := $(wildcard ../core/*.h) $(wildcard ../hal/*.h) $(wildcard *.h)

all: $(BIN)

$(BIN): $(SRC) $(HDR)
	$(CXX) $(CXXFLAGS) $(CPPFLAGS) $(SRC) -o $(BIN)
	./$(BIN)

clean:
	rm -f $(BIN)

.PHONY: all clean
