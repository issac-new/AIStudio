// overlay/runtime-verify · 验证错误族（浏览器/服务/小程序三个生产者共用）。
//
// 独立成文件的原因：runtime-verify.ts 会 import 三个生产者做注册，生产者若反向
// import runtime-verify 里的错误类就成环。错误码是 REST 状态映射的唯一依据。
export type RuntimeVerifyErrorCode =
  | 'CAPABILITY_ABSENT'
  | 'PROJECT_ABSENT'
  | 'VERIFY_FAILED'
  | 'INVALID_INPUT'

export class RuntimeVerifyError extends Error {
  constructor(public code: RuntimeVerifyErrorCode, message: string) {
    super(message)
    this.name = 'RuntimeVerifyError'
  }
}
