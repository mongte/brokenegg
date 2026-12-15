#!/usr/bin/env python3
"""brokenegg 하위 에이전트 ↔ 위키 연동 훅(SubagentStart · SubagentStop). pinta 의 .claude/hooks/agent-context.py 를 줄인 판.

- SubagentStart: 모든 하위 에이전트 맥락(additionalContext)에 「# brokenegg 맥락」 블록을 넣는다.
  ① 위키(공통 지식) 쓰는 법: 찾는 법(bwiki), 믿는 정도, 위키 제안 형식
  ② 작업 영역별로 먼저 읽을 노트(지시문 대신 cwd·에이전트 유형으로 고르지 않고 표 전체를 짧게 싣는다. 노트가 적어 고르는 것보다 싸다)
  ③ 사고 규칙 한 줄씩(wiki/ 의 `type: incident` 노트 frontmatter `rule`)
  왜: pinta 측정(2026-10-10~15)에서 지시문에 위키 경로가 없으면 하위 에이전트 대부분이 위키를 열지 않았다. 지시문에 매번 붙여 넣지 않게 훅이 넣는다.
- SubagentStop: 에이전트 끝 보고(last_assistant_message)에 「### 위키 제안」 블록이 있으면 그 블록들을
  `.wiki-curator/inbox/<YYYYMMDD-HHMMSS>-agent-<유형>-<해시>.md` 로 저장한다. 상주 정리 에이전트(bcur)가 반영한다.
  같은 내용은 한 번만 저장한다(내용 해시). 막지 않는다(decision 을 내지 않는다).
- 어떤 오류도 에이전트를 막지 않는다: 실패는 `.wiki-curator/logs/agent-context.log` 에 남기고 `{}` 를 낸다.
- 시험: `python3 -I .claude/hooks/agent-context.py --selftest`
"""
import hashlib
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.realpath(__file__))
WORKSPACE = os.path.realpath(os.environ.get("BCUR_WORKSPACE") or os.path.join(HERE, "..", ".."))
VAULT = os.path.join(WORKSPACE, "brokenegg-doc")
WIKI = os.path.join(VAULT, "wiki")
RT = os.environ.get("BCUR_HOME") or os.path.join(WORKSPACE, ".wiki-curator")
INBOX = os.path.join(RT, "inbox")
LOG = os.path.join(RT, "logs", "agent-context.log")

# 맥락이 쓸모없는 유형(도움말·설정·정리 에이전트 자신)
SKIP_AGENT_TYPES = ("", "claude-code-guide", "statusline-setup", "brokenegg-wiki-curator", "web-fetch")
MAX_BYTES = 6000
RULES_MAX = 12

AREAS = [
    ("새 페이지·섹션·스타일(apps/brokenegg-app UI)", ["디자인 시스템 - 페이지 레이아웃 패턴", "디자인 시스템 - 디자인 토큰", "디자인 시스템 - 컴포넌트"], "/brokenegg-page"),
    ("홈페이지 문구", ["랜딩 페이지 카피", "메인 카피"], None),
    ("QR 3D 뷰어·Godot·R2·Worker(workers/godot-viewer, viewer 라우트)", ["핵심 기술 - 3D 웹뷰어 배포 아키텍처"], "/godot-web-viewer"),
    ("어드민 로그인·업로드·Supabase(features/admin-*)", ["핵심 기술 - 어드민 (업로드·인증)"], None),
    ("회사·솔루션 사실(대표·연락처·고객사·DPP·안전교육)", ["회사 개요", "솔루션 - 3D 디지털제품여권 (DPP)", "솔루션 - 산업안전위험 교육"], None),
]

PROPOSAL_HEAD_RE = re.compile(r"^#{2,4}\s*위키\s*제안\s*$", re.M)
NEXT_HEAD_RE = re.compile(r"^#{1,4}\s+\S", re.M)


def _log(msg):
    try:
        os.makedirs(os.path.dirname(LOG), exist_ok=True)
        with open(LOG, "a", encoding="utf-8") as f:
            f.write("%s %s\n" % (time.strftime("%Y-%m-%dT%H:%M:%S"), msg))
    except Exception:
        pass


def is_under_workspace(path):
    try:
        p = os.path.realpath(path)
        return os.path.commonpath([WORKSPACE, p]) == WORKSPACE
    except (ValueError, OSError):
        return False


def _frontmatter(text):
    if not text.startswith("---\n"):
        return {}
    end = text.find("\n---", 4)
    if end < 0:
        return {}
    out = {}
    for ln in text[4:end].splitlines():
        m = re.match(r"^([A-Za-z_]+):\s*(.*)$", ln)
        if m:
            v = m.group(2).strip()
            if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
                v = v[1:-1].replace('\\"', '"')
            out[m.group(1)] = v
    return out


def load_incident_rules():
    """[(노트 이름, rule)] — wiki/ 바로 아래 노트 중 type: incident 이고 rule 이 있는 것."""
    out = []
    try:
        names = sorted(n for n in os.listdir(WIKI) if n.endswith(".md"))
    except OSError:
        return out
    for n in names:
        try:
            with open(os.path.join(WIKI, n), encoding="utf-8") as f:
                head = f.read(4000)
        except OSError:
            continue
        fm = _frontmatter(head)
        if fm.get("type") == "incident" and fm.get("rule"):
            out.append((n[:-3], fm["rule"]))
    return out


def _bwiki():
    for p in (os.path.expanduser("~/.local/bin/bwiki"), os.path.join(WORKSPACE, ".claude", "wiki-curator", "bin", "bwiki")):
        if os.path.exists(p):
            return p
    return os.path.join(WORKSPACE, ".claude", "wiki-curator", "bin", "bwiki")


def build_context(agent_type):
    if agent_type in SKIP_AGENT_TYPES:
        return ""
    vault = VAULT.replace(os.path.expanduser("~"), "~")
    lines = [
        "# brokenegg 맥락 (SubagentStart 훅이 넣었다. 지시문에 같은 내용이 없어도 이 블록을 따른다)",
        "",
        "## 위키(공통 지식) 쓰는 법",
        "- 위치: %s/ (Obsidian 보관함, 노트는 wiki/). 찾기는 `bwiki find <낱말이나 질문>` 로 하고 나온 노트만 읽는다. 긴 노트는 `bwiki section <노트> <절 제목>`. 보관함 전체를 grep 하거나 MOC 를 통째로 읽지 않는다. bwiki 가 PATH 에 없으면 `%s`." % (vault, _bwiki()),
        "- 홈페이지 카피·디자인 기준·회사 사실은 위키가 정본이다. 위키에 없는 사실은 추측하지 않는다.",
        "- 환경변수 값·URL·버킷 이름처럼 빨리 변하는 값은 코드로 다시 확인한다. 위키와 코드가 다르면 코드가 맞다(그 차이를 보고에 적는다). `status: review` 노트의 확인 필요 항목은 사실로 쓰지 않는다.",
        "- 위키 파일은 고치지 않는다. 남길 것(새 결정과 이유, 사고에서 나온 규칙, 위키의 낡은 문장, 빠진 설계)이 있으면 보고 끝에 「### 위키 제안」 블록을 둔다. 훅이 그 블록을 정리 에이전트 inbox 로 옮긴다. 남길 것이 없으면 블록을 쓰지 않는다.",
        "- 「### 위키 제안」 블록은 제안마다 네 줄: `- 종류:` 새 결정 | 사고에서 나온 규칙 | 낡은 문장 | 빠진 내용, `- 노트:` 있는 노트 경로 또는 `새 노트: wiki/<제목>`, `- 내용:` 한두 문장(낡은 문장이면 원문과 지금 값), `- 근거:` 코드 경로:줄·커밋·날짜. 비밀 값(키·토큰·비밀번호)은 쓰지 않는다.",
        "- 이번 작업의 진행 상황(무엇을 고쳤나, 테스트 결과, 다음 할 일)은 위키 제안이 아니다. 이 작업이 끝나도 맞는 지식만 낸다.",
        "",
        "## 작업 영역별 먼저 읽을 노트 (wiki/<이름>.md)",
    ]
    for area, notes, skill in AREAS:
        lines.append("- %s: %s%s" % (area, " · ".join("「%s」" % n for n in notes), " (스킬 %s)" % skill if skill else ""))
    rules = load_incident_rules()
    if rules:
        lines += ["", "## 이 프로젝트에서 났던 사고의 규칙 (자세한 것은 그 노트)"]
        for name, rule in rules[:RULES_MAX]:
            lines.append("- %s — 「%s」" % (rule, name))
        if len(rules) > RULES_MAX:
            lines.append("- 그 밖에 %d개: `bwiki find 사고`" % (len(rules) - RULES_MAX))
    text = "\n".join(lines) + "\n"
    b = text.encode("utf-8")
    if len(b) > MAX_BYTES:
        text = b[:MAX_BYTES].decode("utf-8", errors="ignore") + "\n…(잘림)\n"
    return text


def extract_proposals(msg):
    """끝 보고에서 「### 위키 제안」 블록들(머리 줄 포함)을 뽑는다. 블록은 다음 머리 줄이나 코드펜스 끝까지."""
    if not isinstance(msg, str) or "위키" not in msg:
        return []
    blocks = []
    for m in PROPOSAL_HEAD_RE.finditer(msg):
        rest = msg[m.end():]
        nxt = NEXT_HEAD_RE.search(rest)
        body = rest[: nxt.start()] if nxt else rest
        fence = body.find("\n```")
        if fence >= 0:
            body = body[:fence]
        body = body.strip()
        # 형식 예시만 있는 블록(<…> 자리표시)이나 빈 블록은 버린다
        if not re.search(r"^-\s*(종류|내용)\s*:", body, re.M):
            continue
        if re.search(r"^-\s*내용\s*:\s*<", body, re.M):
            continue
        blocks.append("### 위키 제안\n" + body)
    return blocks


def save_proposals(blocks, agent_type, agent_id):
    if not blocks:
        return None
    content = "\n\n".join(blocks) + "\n"
    h = hashlib.sha256(content.encode("utf-8")).hexdigest()[:10]
    os.makedirs(INBOX, exist_ok=True)
    seen_dirs = [INBOX, os.path.join(RT, "processed")]
    for d in seen_dirs:
        try:
            for root, _dirs, files in os.walk(d):
                if any(h in f for f in files):
                    return None  # 같은 내용을 이미 넣었다
        except OSError:
            pass
    safe_type = re.sub(r"[^A-Za-z0-9_-]", "_", agent_type or "agent")[:40]
    name = "%s-agent-%s-%s.md" % (time.strftime("%Y%m%d-%H%M%S"), safe_type, h)
    header = "<!-- 출처: 하위 에이전트 %s (agent_id %s) 끝 보고, SubagentStop 훅이 저장 -->\n\n" % (agent_type or "?", agent_id or "?")
    tmp = os.path.join(INBOX, "." + name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(header + content)
    final = os.path.join(INBOX, name)
    os.replace(tmp, final)
    return final


def handle(data):
    ev = data.get("hook_event_name")
    cwd = data.get("cwd") or os.environ.get("CLAUDE_PROJECT_DIR") or ""
    if not isinstance(cwd, str) or not cwd or not is_under_workspace(cwd):
        return {}
    agent_type = data.get("agent_type") or ""
    if not isinstance(agent_type, str):
        return {}
    if ev == "SubagentStart":
        text = build_context(agent_type)
        if not text:
            return {}
        return {"hookSpecificOutput": {"hookEventName": "SubagentStart", "additionalContext": text}}
    if ev == "SubagentStop":
        if agent_type in SKIP_AGENT_TYPES:
            return {}
        saved = save_proposals(extract_proposals(data.get("last_assistant_message")), agent_type, data.get("agent_id"))
        if saved:
            _log("위키 제안 저장: %s" % saved)
        return {}
    return {}


def selftest():
    ctx = build_context("general-purpose")
    assert "bwiki find" in ctx and "위키 제안" in ctx, ctx
    assert build_context("brokenegg-wiki-curator") == ""
    msg = "보고 본문\n\n### 위키 제안\n- 종류: 낡은 문장\n- 노트: wiki/회사 개요.md\n- 내용: A 를 B 로\n- 근거: x.ts:1\n\n### 기타\n끝"
    bl = extract_proposals(msg)
    assert len(bl) == 1 and "기타" not in bl[0] and "A 를 B 로" in bl[0], bl
    assert extract_proposals("### 위키 제안\n- 종류: 새 결정 | 낡은 문장\n- 내용: <한두 문장>\n") == []
    assert extract_proposals("위키 제안 없음") == []
    print("selftest ok (%d bytes context)" % len(ctx.encode("utf-8")))


def main():
    if "--selftest" in sys.argv:
        selftest()
        return
    if "--print-context" in sys.argv:
        sys.stdout.write(build_context("general-purpose"))
        return
    out = {}
    try:
        data = json.loads(sys.stdin.read())
        if not isinstance(data, dict):
            raise ValueError("입력이 JSON 객체가 아니다")
        out = handle(data)
        if not isinstance(out, dict):
            out = {}
    except BaseException as e:  # 훅은 죽지 않는다
        _log("agent-context: %s: %s" % (type(e).__name__, e))
        out = {}
    try:
        sys.stdout.write(json.dumps(out, ensure_ascii=False))
        sys.stdout.flush()
    except BaseException:
        pass


if __name__ == "__main__":
    main()
    sys.exit(0)
