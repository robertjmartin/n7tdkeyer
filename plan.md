# N7TD Logger / Keyer

## Summary
A fully transcribing logging system for CW (morse code) radio operation. It combines two parts, the N7TD logger which is a PC/Phone/Tablet application. The N7TD keyer is an Ardunio based hardware project to support automatic sending of morse code as well as capture from an iambic paddle.

## Overview
The primary use is to log short QSOs. User will use keyboard (on screen or physical) to transcribe what they hear. The idea is to type everything heard without needing to categorize. Other logging apps have different fields for RST, refs as well as a notes field they could log anything else. Navigating between these fields is difficult and does not capture a true transcript.

Sending is captured the the N7TD keyer device. This has 3 physical connections.

1. Iamabic Key
2. Output to radio
3. Serial connection to Logger app 

The operator can send through a few different means. Operating the key directly, goes directly to the radio and also send to the Logger for capture. They can type on the keyboard in the Logger app. They can use automated reponses specific to the activity SOTA, POTA, Contest, etc. 

### Modes

#### CQ
This mode is not in a QSO. Here user is transmitting to anyone. Common transmissions will be "QSL?" and "CQ" type calls. During this mode user will enter a callsign they want to start a QSO with. Other common things to trasmit would be partial callsign "N7?". We log evertying here since we are capturning full transcript but not typically exported as this is not part of a QSL.

The operators needs to capture a callsign and an RST of how well they heard that operator to enter QSO mode.

#### QSO Transmit
After a callsign and RST is recorded we enter QSO mode. For short pota/contest style we this can be mostly send automatically with macros. Alternatively messages can be typed on keyboard or with iambic key. Either way the QSO text is logged.

#### QSO Receive
When receiving during a QSO, the operator will type everything they hear.
