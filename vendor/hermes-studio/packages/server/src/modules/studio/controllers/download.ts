import { authorizeShareDownload } from '../services/session-shares/access'
import { basename, extname, isAbsolute, resolve } from 'path'
import {
  createFileProvider,
  localProvider,
  isInUploadDir,
  validatePath,
  resolveProfileFilePath,
} from '../services/files/file-provider'
import { getActiveProfileName } from '../public/profile-config'
// HERMES_CUSTOM[SecFileRootSandbox] BEGIN: root 参数沙箱校验
import { isPathWithin } from '../../hermes/services/runtime/path'
import { getHermesBaseDir } from '../../hermes/services/profiles/profile'
// HERMES_CUSTOM[TaskWorkspaceAllowlist] BEGIN: 放行任务 workspace_path 越界请求
import { isWithinKnownTaskWorkspace, primeTaskWorkspaceCache } from '../../../custom/services/hermes/task-workspace-cache'
// HERMES_CUSTOM[TaskWorkspaceAllowlist] END
// HERMES_CUSTOM[SecFileRootSandbox] END
import { createAppImagePreview } from '../services/files/app-image-preview'

// MIME type mapping for common extensions
const MIME_MAP: Record<string, string> = {
  '.txt': 'text/plain',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.csv': 'text/csv',
  '.md': 'text/markdown',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.gz': 'application/gzip',
  '.tar': 'application/x-tar',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.py': 'text/x-python',
  '.ts': 'text/typescript',
  '.tsx': 'text/typescript',
  '.rs': 'text/x-rust',
  '.go': 'text/x-go',
  '.java': 'text/x-java',
  '.c': 'text/x-c',
  '.cpp': 'text/x-c++',
  '.h': 'text/x-c',
  '.sh': 'text/x-shellscript',
  '.yaml': 'text/yaml',
  '.yml': 'text/yaml',
  '.toml': 'text/toml',
  '.log': 'text/plain',
}

function getMimeType(fileName: string): string {
  const ext = extname(fileName).toLowerCase()
  return MIME_MAP[ext] || 'application/octet-stream'
}

function requestedProfile(ctx: any): string {
  return ctx.state?.profile?.name || getActiveProfileName() || 'default'
}

export async function download(ctx: any) {
  const filePath = ctx.query.path as string | undefined
  const fileName = ctx.query.name as string | undefined
  const variant = ctx.query.variant as string | undefined
  const root = (ctx.query.root as string | undefined)?.trim() || undefined

  if (!filePath) {
    ctx.status = 400
    ctx.body = { error: 'Missing path parameter', code: 'missing_path' }
    return
  }

  try {
    const profile = requestedProfile(ctx)
    // HERMES_CUSTOM[TaskWorkspaceAllowlist] BEGIN: 仅越界路径需要放行清单——
    // 沙箱内路径不再被任务 workspace CLI 预热拖住（与 files.ts list 同修）；
    // coding-agent 工作区由静态前缀放行，无需等待 CLI 缓存刷新
    if (root && !isPathWithin(resolve(root, filePath), getHermesBaseDir()) && !isWithinKnownTaskWorkspace(resolve(root, filePath))) {
      await primeTaskWorkspaceCache()
    }
    // HERMES_CUSTOM[TaskWorkspaceAllowlist] END
    // Validate the path first
    // Support both absolute and relative paths
    // Support both absolute and relative paths; when a root is provided,
    // resolve the relative path against it (same semantics as files/list).
    // HERMES_CUSTOM[SecFileRootSandbox] BEGIN: root 必须落在 hermes base 沙箱内，且要求 super_admin
    let validPath: string
    if (ctx.state?.sessionShare) {
      validPath = await authorizeShareDownload(ctx.state.sessionShare, filePath)
    } else if (isAbsolute(filePath)) {
      validPath = validatePath(filePath)
    } else if (root) {
      // HERMES_CUSTOM[TaskWorkspaceReadonlyOpen] BEGIN: 任务工作区根放行只读下载
      // 用户令（2026-11-04 spec）：已知任务工作区只读面放开（list/stat 同修）；
      // 冷缓存先 prime 再复查。非任务根仍要求 super_admin。
      if (ctx.state.user?.role !== 'super_admin') {
        const gateCandidate = resolve(root, filePath)
        if (!isWithinKnownTaskWorkspace(gateCandidate)) {
          await primeTaskWorkspaceCache()
          if (!isWithinKnownTaskWorkspace(gateCandidate)) {
        ctx.status = 403
        ctx.body = { error: 'root parameter requires super administrator privileges', code: 'forbidden' }
        return
          }
        }
      }
      // HERMES_CUSTOM[TaskWorkspaceReadonlyOpen] END
      const hermesBase = getHermesBaseDir()
      const candidate = resolve(root, filePath)
      // HERMES_CUSTOM[TaskWorkspaceAllowlist] BEGIN: 越界时放行已知任务 workspace_path
      if (!isPathWithin(candidate, hermesBase) && !isWithinKnownTaskWorkspace(candidate)) {
      // HERMES_CUSTOM[TaskWorkspaceAllowlist] END
        ctx.status = 403
        ctx.body = { error: 'Requested path is outside the hermes base sandbox', code: 'invalid_path' }
        return
      }
      validPath = validatePath(candidate)
    } else {
      validPath = resolveProfileFilePath(filePath, profile)
    }
    // HERMES_CUSTOM[SecFileRootSandbox] END

    // Choose provider: always use local for upload directory files
    let data: Buffer
    if (ctx.state?.sessionShare || isInUploadDir(validPath)) {
      data = await localProvider.readFile(validPath)
    } else {
      const provider = await createFileProvider(profile)
      data = await provider.readFile(validPath)
    }

    // Determine filename and MIME type
    const name = fileName || basename(validPath)
    let mime = getMimeType(name)
    let responseData = data
    if (variant === 'app-image') {
      const preview = await createAppImagePreview(data, mime)
      responseData = preview.data
      mime = preview.mime
      ctx.set('X-Hermes-Image-Variant', preview.optimized ? 'compressed' : 'original')
      ctx.set('X-Hermes-Original-Bytes', String(preview.originalBytes))
    }

    // Set response headers
    ctx.set('Content-Type', mime)
    ctx.set('Content-Disposition', `attachment; filename="${encodeURIComponent(name)}"; filename*=UTF-8''${encodeURIComponent(name)}`)
    ctx.set('Content-Length', String(responseData.length))
    ctx.set('Cache-Control', 'no-cache')
    ctx.set('X-Content-Type-Options', 'nosniff')
    ctx.body = responseData
  } catch (err: any) {
    const code = err.code || 'unknown'
    const statusMap: Record<string, number> = {
      missing_path: 400,
      invalid_path: 400,
      not_found: 404,
      ENOENT: 404,
      file_too_large: 413,
      unsupported_backend: 501,
      backend_error: 502,
      backend_timeout: 504,
    }
    ctx.status = Number(err.status) || statusMap[code] || 500
    ctx.body = { error: err.message, code }
  }
}
