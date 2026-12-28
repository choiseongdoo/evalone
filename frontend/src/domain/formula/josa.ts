/**
 * 이름 뒤에 붙는 조사를 받침에 맞게 고른다. 오류 문장을 자연스럽게 쓰기 위한 것이다.
 * 한글과 숫자로 끝나는 말만 판단하고, 그 밖에는 "은(는)"처럼 둘 다 적는다.
 */

export type JosaKind = '은는' | '이가' | '을를' | '으로' | '이라'

const DIGIT_HAS_FINAL = [true, true, false, true, false, false, true, true, true, false]
const DIGIT_FINAL_IS_RIEUL = [false, true, false, false, false, false, false, true, true, false]

/** 마지막 글자의 받침. 'none' 없음, 'rieul' ㄹ, 'other' 그 밖의 받침, null 알 수 없음 */
function finalConsonant(word: string): 'none' | 'rieul' | 'other' | null {
  if (word.length === 0) return null
  const ch = word[word.length - 1]
  const code = ch.charCodeAt(0)
  if (code >= 0xac00 && code <= 0xd7a3) {
    const index = (code - 0xac00) % 28
    if (index === 0) return 'none'
    return index === 8 ? 'rieul' : 'other'
  }
  if (ch >= '0' && ch <= '9') {
    const digit = code - 48
    if (!DIGIT_HAS_FINAL[digit]) return 'none'
    return DIGIT_FINAL_IS_RIEUL[digit] ? 'rieul' : 'other'
  }
  return null
}

/** 조사만 돌려준다. 예: josa('배점', '은는') → '은' */
export function josa(word: string, kind: JosaKind): string {
  const final = finalConsonant(word)
  switch (kind) {
    case '은는':
      return final === null ? '은(는)' : final === 'none' ? '는' : '은'
    case '이가':
      return final === null ? '이(가)' : final === 'none' ? '가' : '이'
    case '을를':
      return final === null ? '을(를)' : final === 'none' ? '를' : '을'
    case '으로':
      return final === null ? '(으)로' : final === 'other' ? '으로' : '로'
    case '이라':
      return final === null ? '(이)라' : final === 'none' ? '라' : '이라'
  }
}

/** 말에 조사를 붙여 돌려준다. 예: withJosa('최저입찰가격', '을를') → '최저입찰가격을' */
export function withJosa(word: string, kind: JosaKind): string {
  return word + josa(word, kind)
}
