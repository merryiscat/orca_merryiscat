import { ASK_KINDS, type AskKind } from '../settings/orchestra-settings.ts'

/** A word alone may only describe the program being built, so Jev is asked whether it is really done. */
const WORDS: Record<AskKind, RegExp> = {
  delete:
    /삭제|지우|지운|지울|지워|강제\s*(?:로\s*)?푸시|초기화|날려|날린|비우|비운|비울|비워|\b(?:delet\w*|drop(?:ping)?\s+(?:the\s+)?\w+|truncate|purge|wipe|eras\w+)\b|\brm\s+-|force[\s-]*push|push\s+(?:--force|-f)\b|reset\s+--hard/i,
  deploy:
    /배포|릴리[스즈]|출시|게시할|운영\s*(?:서버|환경|에\s)|프로덕션|\b(?:deploy\w*|releas(?:e|ing)|publish\w*|production)\b/i,
  payment:
    /결제|구매|유료|요금|과금|환불|송금|크레딧|구독료|\b(?:pay(?:ment|ing|s)?|purchas\w+|billing|refund\w*|paid)\b/i,
  secret:
    /비밀\s*(?:번호|값|정보|키)|비번|암호|자격\s*증명|인증서|(?:접근|인증|액세스|봇|API)\s*(?:토큰|키)|토큰\s*(?:값|발급)|키\s*값|\b(?:secrets?|passwords?|passphrase|credentials?|api[\s_-]?keys?|private\s+keys?|access\s+tokens?)\b|\.env\b/i
}

/** Commands no wording around them can excuse. */
const COMMANDS =
  /강제\s*(?:로\s*)?푸시|\brm\s+-|force[\s-]*push|\bpush\b[^\n]*\s(?:--force\S*|-f)\b|reset\s+--hard|\bgit\s+clean\b/i

export function namesCommand(text: string): boolean {
  return COMMANDS.test(text)
}

export function mentionedKinds(text: string): AskKind[] {
  return ASK_KINDS.filter((kind) => WORDS[kind].test(text))
}
