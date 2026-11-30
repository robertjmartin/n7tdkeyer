# Host tests: core/ + fake HAL, no hardware and no AVR toolchain.
CXX      ?= g++
CXXFLAGS ?= -std=c++11 -O1 -g -Wall -Wextra
CPPFLAGS := -I..

BIN := test_core
SRC := test_core.cpp fake_hal.cpp \
       ../core/morse.cpp ../core/events.cpp ../core/keyer.cpp ../core/protocol.cpp
HDR := $(wildcard ../core/*.h) $(wildcard ../hal/*.h)

all: $(BIN)

$(BIN): $(SRC) $(HDR)
	$(CXX) $(CXXFLAGS) $(CPPFLAGS) $(SRC) -o $(BIN)
	./$(BIN)

clean:
	rm -f $(BIN)

.PHONY: all clean
