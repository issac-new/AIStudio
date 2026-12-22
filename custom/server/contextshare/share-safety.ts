// 上下文共享安全闸（L058）：密钥拦截 + PII 掩码；只返回规则名与行号，绝不外泄密钥原文。
import { SECRET_RULES } from '../secaudit/repo-scan'
import { redactLines } from '../contextarchive/redact'

export interface SecretRisk {
  rule: string
  line: number
}

export type SanitizeResult =
  | { safe: true; text: string; piiMaskedCount: number }
  | { safe: false; rules: string[]; lines: number[]; reason: string }

const BEARER_RULE = { rule: 'bearer-token', pattern: /Bearer\s+[A-Za-z0-9._~+/=-]{16,}/ }
// 允许 DB_PASSWORD / JWT_SECRET / GITHUB_TOKEN / export API_KEY 等带下划线/连字符前缀的键名；值 ≥6 字符覆盖短口令。
const ASSIGNED_CREDENTIAL_RULE = {
  rule: 'assigned-credential',
  pattern: /(?:^|[^A-Za-z0-9])(?:[A-Za-z0-9]+[_-])*(?:api[_-]?key|access[_-]?token|token|secret|password|passwd)\s*[:=]\s*["']?[^\s"']{6,}/i,
}
const URL_PASSWORD_RULE = { rule: 'url-password', pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]+@/i }

const ASSIGNED_RULE_NAMES = new Set(['assigned-password', 'assigned-credential'])
const ENV_NAME_RE = /^[A-Z][A-Z0-9_]{2,}$/
const PURE_HEX_RE = /^([A-F0-9]{6,}|[a-f0-9]{16,})$/i
const URL_USERINFO_RE = /(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi

/** 环境变量名引用或占位符必须「整串」就是引用形态，前后拼接真密钥（如 ${X}hunter99）不算引用。 */
function isNonSecretReference(rawValue: string): boolean {
  let value = rawValue.trim()
  // 仅剥离成对的外层引号，不单边剥引号掩盖真实值
  if ((value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)) {
    value = value.slice(1, -1).trim()
  }
  if (!value) return true
  if (/^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(value)) return true
  if (/^<[^<>\s]{1,60}>$/.test(value)) return true
  if (/^\*{3,}$/.test(value)) return true
  // 大写环境变量名豁免时排除纯 hex 串（如 ABCDEF1234567890），避免把大写十六进制令牌当变量名放行
  if (ENV_NAME_RE.test(value) && !PURE_HEX_RE.test(value)) return true
  return false
}

/** 从赋值规则命中片段里取等号/冒号右侧的值部分，供占位符排除判断。 */
function assignedValuePart(matchText: string): string {
  const idx = matchText.search(/[:=]/)
  let v = (idx >= 0 ? matchText.slice(idx + 1) : matchText).trim()
  // 不同规则对右引号是否纳入捕获不同：统一剥首个开引号，若末尾还有同种闭引号再剥闭引号
  if (v.startsWith('"') || v.startsWith("'")) {
    const q = v[0] as string
    v = v.slice(1)
    if (v.endsWith(q)) v = v.slice(0, -1)
  }
  return v.trim()
}

/** 克隆正则消除 /g /y 状态位，供逐行无状态扫描。 */
function statelessGlobal(source: RegExp): RegExp {
  const flags = source.flags.replace(/[gy]/g, '')
  return new RegExp(source.source, `${flags}g`)
}

export function findSecretRisks(text: string): Array<{ rule: string; line: number }> {
  const rules = [...SECRET_RULES, BEARER_RULE, ASSIGNED_CREDENTIAL_RULE, URL_PASSWORD_RULE].map((r) => ({
    rule: r.rule,
    re: statelessGlobal(r.pattern),
  }))
  const lines = text.split(/\r?\n/)
  const found: SecretRisk[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i] ?? ''
    const lineNo = i + 1
    for (const { rule, re } of rules) {
      re.lastIndex = 0
      let m = re.exec(lineText)
      while (m !== null) {
        const isPlaceholderAssign = ASSIGNED_RULE_NAMES.has(rule) && isNonSecretReference(assignedValuePart(m[0]))
        if (!isPlaceholderAssign) {
          found.push({ rule, line: lineNo })
          break
        }
        if (m[0].length === 0) break
        m = re.exec(lineText)
      }
    }
  }
  found.sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule))
  return found
}

/** 单布尔快捷判断（供 process-index 来源行过滤复用同一密钥规则族）。 */
export function hasSecretRisk(text: string): boolean {
  return findSecretRisks(text).length > 0
}

export function sanitizeSharedText(text: string, companies?: string[]): SanitizeResult {
  const risks = findSecretRisks(text)
  if (risks.length > 0) {
    const rules = [...new Set(risks.map((r) => r.rule))].sort()
    const lineNumbers = [...new Set(risks.map((r) => r.line))].sort((a, b) => a - b)
    const reason = `文本含密钥/凭据形态（规则：${rules.join('、')}；行 ${lineNumbers.join('、')}），请改用环境变量名引用（如 \${API_TOKEN}）后再共享`
    return { safe: false, rules, lines: lineNumbers, reason }
  }

  const originalLines = text.split(/\r?\n/)
  const cleanedLines = originalLines.map((line) => line.replace(URL_USERINFO_RE, '$1***:***@'))
  const maskedLines = redactLines(cleanedLines, companies ?? [])
  let piiMaskedCount = 0
  for (let i = 0; i < maskedLines.length; i += 1) {
    if (maskedLines[i] !== originalLines[i]) piiMaskedCount += 1
  }
  return { safe: true, text: maskedLines.join('\n'), piiMaskedCount }
}
