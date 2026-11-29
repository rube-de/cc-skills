# Maps Jev's answers to deny / ask / pass using config/policy.json, with config.json's `policy`
# ($user) laid over it: a question's fields merge, null removes the question's policy.
# Inputs: the API response on stdin, $policy and $body (slurped files), $user, $secs (curl time).

if (.answers | type) != "object" then error("response has no answers") else . end
# Every question sent needs a score from 0 to 1, or the answer is unusable: an empty {"answers": {}}
# must not read as "nothing flagged". The eval's replay sends no questions, so it skips this.
| . as $r
| ($body[0].questions | if type == "object" then keys else [] end
    | map(select($r.answers[.] | (type == "object" and (.noul | type) == "number" and .noul >= 0 and .noul <= 1) | not))) as $bad
| if ($bad | length) > 0 then error("no usable score for \($bad | join(", "))") else . end
| (
    ($user.policy | if type == "object" then . else {} end) as $mine
    | reduce ($mine | to_entries[]) as $e ($policy[0];
        if $e.value == null then del(.[$e.key])
        # An invalid threshold keeps the shipped one; config-problems.jq reports it.
        elif ($e.value | type) == "object" then .[$e.key] = ((.[$e.key] // {}) + ($e.value
          | with_entries(select((.key | IN("ask", "deny", "soften") | not) or (.value | type == "number" and . >= 0 and . <= 1)))))
        else .
        end)
  ) as $p
| (.answers | with_entries(.value |= .noul)) as $probs
| def at($t; $k): $t[$k] | if type == "number" then . else null end;
  [
    $probs | to_entries[]
    | select((.value | type) == "number" and $p[.key] != null)
    | . as $e
    | $p[.key] as $t
    | ($t.label // $e.key) as $label
    | if at($t; "deny") != null and $e.value >= at($t; "deny") then {level: 2, label: $label, p: $e.value}
      elif at($t; "ask") != null and $e.value >= at($t; "ask") then {level: 1, label: $label, p: $e.value}
      else empty
      end
  ] as $hits
| [
    # A "soften" question (user_requested) turns a Jev deny into an ask. It never passes a call.
    $probs | to_entries[]
    | select((.value | type) == "number" and $p[.key] != null)
    | . as $e
    | $p[.key] as $t
    | select(at($t; "soften") != null and $e.value >= at($t; "soften"))
    | {label: ($t.label // $e.key), p: $e.value}
  ] as $soft
| (if any($hits[]; .level == 2) then "deny" elif ($hits | length) > 0 then "ask" else "pass" end) as $base
| ($base == "deny" and ($soft | length) > 0) as $softened
| def pct: "\(.label) (\(.p * 100 | round)%)";
  {
    model: .model,
    probs: $probs,
    latency_s: ($secs | tonumber? // null),
    input: $body[0].state.tool_call.input,
    decision: (if $softened then "ask" else $base end),
    why: (
      ($hits | sort_by(-.p) | map(pct) | join(", "))
      + (if $softened then "; asking instead of blocking: \($soft | map(pct) | join(", "))" else "" end)
    )
  }
