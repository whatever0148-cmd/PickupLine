# PickupLine

[Open the text simulator](https://whatever0148-cmd.github.io/PickupLine/)

A volunteer calls to collect donated food. PickupLine asks where they can go, how many boxes they can carry and when they can arrive. It reads back one route and waits for confirmation. If two callers want the same route, only the first confirmation succeeds.

Track 1 · Twilio Voice AI Hackathon · English · inbound only

## Try it offline

1. Double-click index.html. No install, account, microphone, sound or server is needed.
2. Click Agree · 1. Click the North example. The pickup stays open.
3. Type “Actually four boxes at four PM” and click Send. Check that the offer changes to Oak Market.
4. Click Confirm. Pickup 22 changes to claimed. Click New call to try again with the remaining routes. Reload to reset.

The page simulates speech with text. It never connects to the telephone service. Its board belongs to that tab.

## Check it

With Node.js 24, run these commands. No package installation is needed.

    cd PickupLine-Review
    node --test test.js

[Judge instructions](JUDGES.md) cover interrupted speech and competing confirmations. Tests exercise the dialogue, conflicting claims, page script syntax and a mock Twilio client on loopback. The client signs fake requests, checks refusal and replay handling, sends masked WebSocket frames and verifies the resulting assignment. No real call or browser test has been performed.

## How an inbound call works

1. Twilio sends a signed POST to /voice. The server returns a keypad consent prompt. Silence or any digit other than 1 ends the call without starting ConversationRelay.
2. A signed POST to /consent with digit 1 returns Connect and ConversationRelay TwiML. The one-use socket path expires after 60 seconds. The adapter checks the upgrade signature and matches the setup call ID to the consent request.
3. ConversationRelay handles AI speech recognition and synthesis. Only final English prompts reach pickup.js. A deterministic dialogue manager extracts fields and filters the fixed inventory. There is no Gemini or other LLM. Say “North, two boxes at two PM”, “restart”, “confirm” or “stop”.
4. A confirmed route changes in memory and the operator console prints its number, locations and time. Stop ends the assignment flow. The caller must hang up to disconnect. There is no outbound dialer, recording feature or callback.

## Deployment reference only

No service was configured or contacted. A future authorized deployment needs a ConversationRelay-enabled Twilio account and a voice number. The contest rules say ordinary trial accounts lack ConversationRelay.

1. On a private host with Node 24, configure PUBLIC_ORIGIN as the exact public HTTPS origin without a path, port or trailing slash. Supply TWILIO_AUTH_TOKEN through the host's private environment. Never put credentials in the page or source.
2. Run node server.js. Forward HTTPS POST /voice and /consent and WSS /relay/* to 127.0.0.1 port 8080 with TLS termination, unchanged paths, signature headers and WebSocket upgrades. Use default Twilio HMAC-SHA1 signing.
3. In Twilio Console open Phone Numbers → Manage → Active numbers → the inbound number → Voice configuration. Set “A call comes in” to Webhook, HTTP POST, the public origin followed by /voice. Save.
4. Before claiming live support, verify rejection, consent, speech recognition, readback, confirmation, disconnect and the console assignment with an authorized inbound test.

## Limits

Fictional locations and same-day 2 or 4 PM slots only. No clock check, identity verification, persistent store, actual dispatch or multi-process coordination. Restarting resets the routes. Use one process. Speech outside the supported phrases can be misunderstood. Check the readback. The server implements a small text WebSocket adapter with a 65,535-byte limit. Live handshake and speech behavior remain unverified. The app does not log caller numbers or transcripts. Twilio receives call metadata and processes speech after consent. Review provider retention and local consent requirements before real use.

## References

- [Contest rules, section 4](https://twilio.devpost.com/rules)
- [ConversationRelay onboarding](https://www.twilio.com/docs/voice/conversationrelay/onboarding)
- [TwiML ConversationRelay](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay)
- [WebSocket messages](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages)
- [Gather](https://www.twilio.com/docs/voice/twiml/gather)
- [Webhook signatures](https://www.twilio.com/docs/usage/webhooks/webhooks-security)
