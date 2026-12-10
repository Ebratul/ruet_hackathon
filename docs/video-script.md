# Explanation video: 2-minute script

> Used only to break ties. Speak over the README architecture diagram and a terminal running the Night 0 harness.

**0:00–0:20 · What it is.**
"Night Watch is Byte City Bank's real-time rule engine. It is one Node.js and TypeScript service with two
endpoints, `/health` and `/decide`. Every event of a banking night comes in, gets put in order, is applied to that night's
ledger, is judged against the risk desk's rules, and gets back exactly one answer, synchronously."

**0:20–0:50 · Architecture in four sentences.**
"Each request is validated first, and every 400 code is checked in one place. Then it goes to its night's sequencer,
which holds it until its `seq` comes up. Processing itself is one fully synchronous function: money in,
frozen check, funds check, rules, hold capacity, freeze, apply. Every response is stored as the exact bytes we sent,
so a duplicate gets the identical answer even after the rules change."

**0:50–1:25 · English rules become exact rules.**
"The desk speaks its rules, so we wrote a deterministic compiler. There is no AI model at runtime, so the same
night always gets the same answers in milliseconds. It first removes the outcome words: approve, hold or decline,
the reason, freeze, and whether to stop. Then it parses the grouping, such as 'both … and', 'either … or',
'all of these' and 'it is not the case that', with a backtracking parser that picks the cleanest split. Each subject is
matched to the published keyword table by its *signature*: what is counted, which events, which key, which window,
and whether the current event counts. Something the table doesn't define becomes a missing fact, exactly as the
rule language says. The two practice rulesets compile to exactly the trees printed in the PDF."

**1:25–1:45 · Ordering and duplicates.**
"Out-of-order events wait in a buffer. If a gap isn't filled within `gap_timeout_ms`, we give the slot up and
move on, and a late copy gets `409 STALE_SEQ`. The same seq with a different payload gets `PAYLOAD_MISMATCH`."

**1:45–2:00 · Ledger under concurrency.**
"Node runs our pipeline on one thread, and there is no `await` between reading a balance and writing it. So thirty
simultaneous withdrawals can never overdraw an account, and our test proves exactly the right number are
approved. Night 0 passes 40 of 40 checks, and 56 more tests cover the hidden-night scenarios."
