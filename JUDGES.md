# PickupLine | Local judging guide

This is a silent protocol test with fictional pickups. It uses Node.js 24, loopback sockets and a mock signing key. No account, phone, browser or installation is needed beyond Node.

1. Open a terminal in `PickupLine-Review`.
2. Run `node --test test.js`. Check for seven passes and zero failures.
3. Look for the last three tests. Each uses signed consent requests and masked WebSocket frames with [ConversationRelay messages](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages).

| Scenario | What the test checks |
| --- | --- |
| Caller says “yes” during the Maple Bakery offer | The route is read back again. A partial “confirm” cannot book it. The caller can correct the time or stop. |
| Caller interrupts the confirmation | A fresh confirmation books pickup 21. The next utterance after an interruption or a request to repeat retrieves the same receipt. The operator gets one assignment. |
| Two callers confirm Elm Grocer together | Only one gets pickup 24. The other hears that it was taken and cannot replay the winner’s receipt. |

Recovery depends on an interrupt event arriving before the final prompt. Receipts last only on the same connection. The board is shared within one process. The typed simulator has its own board.

Live speech, timing and phone access remain unverified. The [contest rules](https://twilio.devpost.com/rules) require a working phone demonstration and public YouTube video. This inbound design needs a dialable number with ConversationRelay access, which ordinary trial accounts lack.
