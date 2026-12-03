#!/usr/bin/env bash
# End-to-end check of the "Evaluate with AI" feature against the live Supabase project.
#
# Prereqs (once):
#   1. Add the GEMINI_API_KEY secret: Supabase Dashboard -> Edge Functions -> Secrets.
#   2. Create TWO throw-away users: Dashboard -> Authentication -> Users -> Add user (tick "Auto Confirm User").
#   3. export VERIFY_EMAIL_A=... VERIFY_PASS_A=... VERIFY_EMAIL_B=... VERIFY_PASS_B=...
#   4. bash tools/verify_ai_eval.sh        (then delete the two users in the dashboard)
#
# It: rejects an unauthenticated call; seeds an attempt with one strong and one deliberately weak answer for A;
# calls evaluate-interview as A (expects scores, strong > weak); checks the rows are stored and that B can neither
# read A's evaluation nor evaluate A's attempt; then deletes the seeded attempt (cascades to answers + evaluations).
# Exit codes: 0 = all passed, 1 = a check failed, 2 = GEMINI_API_KEY secret not set yet (everything else passed).
# Nothing here prints keys or passwords. The publishable key below is public by design.
set -uo pipefail
U="${SUPABASE_URL:-https://ccsmjphgoxetkriyrzgn.supabase.co}"
K="${SUPABASE_ANON_KEY:-sb_publishable_j5xsykCOKeeH1TLFw-aovA_-YcjBpCx}"
: "${VERIFY_EMAIL_A:?set VERIFY_EMAIL_A}" "${VERIFY_PASS_A:?}" "${VERIFY_EMAIL_B:?}" "${VERIFY_PASS_B:?}"
FAIL=0; ok(){ echo "PASS  $*"; }; bad(){ echo "FAIL  $*"; FAIL=1; }
jq_(){ python3 -c "import json,sys
d=json.load(sys.stdin)
try: print($1)
except Exception as e: print('')"; }
tok(){ curl -s -X POST "$U/auth/v1/token?grant_type=password" -H "apikey: $K" -H 'Content-Type: application/json' \
  -d "$(python3 -c "import json,sys;print(json.dumps({'email':sys.argv[1],'password':sys.argv[2]}))" "$1" "$2")" | jq_ "d['access_token']"; }
A=$(tok "$VERIFY_EMAIL_A" "$VERIFY_PASS_A"); B=$(tok "$VERIFY_EMAIL_B" "$VERIFY_PASS_B")
[ -n "$A" ] && [ -n "$B" ] && ok "signed in both test users" || { bad "sign-in failed (users exist and are confirmed?)"; exit 1; }
FN="$U/functions/v1/evaluate-interview"
api(){ local t=$1; shift; curl -s -H "apikey: $K" -H "Authorization: Bearer $t" -H 'Content-Type: application/json' "$@"; }

c=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$FN" -H "apikey: $K" -H 'Content-Type: application/json' -d '{}')
[ "$c" = 401 ] && ok "unauthenticated call rejected (401)" || bad "unauthenticated call returned $c (expected 401)"
c=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$FN" -H "apikey: $K" -H "Authorization: Bearer $K" -H 'Content-Type: application/json' -d '{}')
[ "$c" = 401 ] && ok "publishable key as bearer rejected (401)" || bad "publishable key as bearer returned $c"

ATT=$(api "$A" -X POST "$U/rest/v1/attempts" -H 'Prefer: return=representation' \
  -d '{"bank_session_id":"01","mode":"practice","title":"AI verify","question_keys":["01-1","01-11"],"status":"completed"}' | jq_ "d[0]['id']")
[ -n "$ATT" ] && ok "seeded attempt $ATT" || { bad "could not seed attempt"; exit 1; }
cleanup(){ api "$A" -X DELETE "$U/rest/v1/attempts?id=eq.$ATT" >/dev/null; echo "cleaned up seeded attempt (delete the two test users in the dashboard)"; }
trap cleanup EXIT
# Q1 = strong model-like answer + passing tests; Q11 (HashMap internals) = deliberately weak/wrong
api "$A" -X POST "$U/rest/v1/answers" -d "$(python3 - "$ATT" <<'PY'
import json,sys
a=sys.argv[1]
print(json.dumps([
 {"attempt_id":a,"question_key":"01-1","self_mark":"confident","run_status":"passed",
  "answer_text":"Single pass with a LinkedHashMap<Character,Integer>, skipping spaces and using map.merge(c,1,Integer::sum); LinkedHashMap keeps first-appearance order. Then values().removeIf(c -> c < 2). O(n) time, O(k) space; null/empty guarded up front. A stream groupingBy(LinkedHashMap::new, counting()) works too but boxes every char and counting() returns Long.",
  "code":"public static Map<Character,Integer> findDuplicates(String s){ Map<Character,Integer> m=new LinkedHashMap<>(); if(s==null||s.isEmpty()) return m; for(char c: s.toCharArray()){ if(c==' ') continue; m.merge(c,1,Integer::sum);} m.values().removeIf(v->v<2); return m; }"},
 {"attempt_id":a,"question_key":"01-11","self_mark":"missed","code":None,"run_status":None,
  "answer_text":"HashMap is sorted by key and is thread safe. Two different objects can never have the same hashCode, and it does not matter if equals and hashCode disagree."}]))
PY
)" | grep -q . && bad "seeding answers failed" || ok "seeded 2 answers (strong + deliberately weak)"

D=$(api "$A" -X POST "$FN" -d "{\"attempt_id\":\"$ATT\",\"dry_run\":true}")
[ "$(echo "$D" | jq_ "d.get('dry_run')")" = True ] && ok "dry run: ownership, daily cap and prompt build work ($(echo "$D" | jq_ "d['prompt_chars']") prompt chars)" || bad "dry run failed: $D"

R=$(api "$A" -X POST "$FN" -d "{\"attempt_id\":\"$ATT\"}"); ERR=$(echo "$R" | jq_ "d.get('error','')")
if [ "$ERR" = not_configured ]; then
  echo "NOTE  GEMINI_API_KEY secret is not set yet (function says: $(echo "$R" | jq_ "d['message']"))"
  [ $FAIL = 0 ] && { echo "Auth checks passed; add the secret and re-run for the full check."; exit 2; } || exit 1
fi
[ -z "$ERR" ] && ok "evaluate-interview returned an evaluation" || { bad "evaluation failed: $R"; exit 1; }
RESP="$R" python3 - <<'PY'
import json,sys,os
e=json.loads(os.environ['RESP'])['evaluation']; qs={q['question_key']:q for q in e['result']['questions']}
good,weak=qs.get('01-1'),qs.get('01-11')
def chk(c,m): print(('PASS  ' if c else 'FAIL  ')+m); return c
ok=all([chk(good is not None and weak is not None,'both questions scored'),
 chk(good and weak and good['score']>weak['score'],f"strong answer outscored weak one ({good and good['score']} vs {weak and weak['score']})"),
 chk(weak and weak['score']<=4,'weak answer scored <= 4/10'), chk(good and good['score']>=6,'strong answer scored >= 6/10'),
 chk(0<=e['overall_rating']<=5,f"overall rating in 0-5 ({e['overall_rating']})"), chk(0<=e['selection_probability']<=100,f"selection probability {e['selection_probability']}%"),
 chk(len(e['weak_topics'])>0 and bool(e['summary']),'weak topics + summary present'), chk(bool(good and good['what_was_good'] and weak['what_was_missing_or_incorrect']),'structured feedback present'),
 chk(e['model'].startswith('gemini'),f"model {e['model']}")])
sys.exit(0 if ok else 1)
PY
[ $? = 0 ] || FAIL=1
N=$(api "$A" "$U/rest/v1/ai_evaluations?attempt_id=eq.$ATT&select=id" | jq_ "len(d)"); [ "${N:-0}" -ge 1 ] && ok "evaluation stored and readable by owner ($N row)" || bad "stored evaluation not readable by owner"
N=$(api "$B" "$U/rest/v1/ai_evaluations?select=id" | jq_ "len(d)"); [ "$N" = 0 ] && ok "user B sees 0 of A's evaluations (RLS)" || bad "user B sees $N evaluations"
c=$(api "$B" -o /dev/null -w '%{http_code}' -X POST "$FN" -d "{\"attempt_id\":\"$ATT\"}"); [ "$c" = 404 ] && ok "user B cannot evaluate A's attempt (404)" || bad "user B evaluate A's attempt returned $c"
c=$(api "$B" -o /dev/null -w '%{http_code}' -X POST "$U/rest/v1/ai_evaluations" -d "{\"attempt_id\":\"$ATT\",\"scope\":\"attempt\",\"model\":\"x\"}"); [[ "$c" =~ ^(401|403)$ ]] && ok "clients cannot insert evaluations directly ($c)" || bad "direct insert returned $c"
c=$(api "$A" -o /dev/null -w '%{http_code}' -X POST "$U/rest/v1/ai_evaluations" -d "{\"attempt_id\":\"$ATT\",\"scope\":\"attempt\",\"model\":\"x\",\"overall_rating\":5}"); [[ "$c" =~ ^(401|403)$ ]] && ok "owner cannot forge an evaluation either ($c)" || bad "owner forged insert returned $c"
[ $FAIL = 0 ] && echo "ALL CHECKS PASSED" || echo "SOME CHECKS FAILED"; exit $FAIL
