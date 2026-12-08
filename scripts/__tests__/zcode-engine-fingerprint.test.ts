// zcode-engine.mjs 构建指纹守门（2026-11-24 N34 清偿批新发现）：
// 引擎启动脚本的「就绪」判定此前只看产物在不在——vendor/zcode 换血到 4.0 后，主检出的
// 引擎服务端产物仍停在 11-11 的 3.18.0 构建，zcode:serve 会原样拉起旧引擎。
// 守门：指纹对基线树对象与补丁序列内容敏感；陈旧判定覆盖产物缺席/戳记缺席/输入变了/
// 产物被改写/旧格式戳记五种。
// 2026-12-08 补产物内容一维：戳记此前只记输入指纹，Ycode 类型检查面把打包出来的
// entry-http.js 盖成转译件后输入没变，判定仍是「就绪」，引擎启动即模块找不到。
import { describe, expect, it } from 'vitest';
import {
  artifactsDigest,
  buildStatus,
  entryArtifacts,
  isBuildFresh,
  sourceFingerprint,
  stampText,
} from '../zcode-engine.mjs';

const STAMP = 'dist/.aistudio-stamp';

describe('构建指纹 sourceFingerprint', () => {
  it('基线换血（树对象变）→ 指纹变', () => {
    const a = sourceFingerprint({ treeOid: 'a1', patches: [] });
    const b = sourceFingerprint({ treeOid: 'b2', patches: [] });
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it('补丁内容或次序变 → 指纹变；同内容重算 → 指纹同', () => {
    const p1 = [['001-a.patch', 'diff --git a/x b/x\n'], ['002-b.patch', 'diff --git a/y b/y\n']];
    const p2 = [['001-a.patch', 'diff --git a/x b/x\nCHANGED'], ['002-b.patch', 'diff --git a/y b/y\n']];
    const p3 = [['002-b.patch', 'diff --git a/y b/y\n'], ['001-a.patch', 'diff --git a/x b/x\n']];
    const f = sourceFingerprint({ treeOid: 't', patches: p1 });
    expect(sourceFingerprint({ treeOid: 't', patches: p1 })).toBe(f);
    expect(sourceFingerprint({ treeOid: 't', patches: p2 })).not.toBe(f);
    expect(sourceFingerprint({ treeOid: 't', patches: p3 })).not.toBe(f);
  });
});

describe('产物集合 entryArtifacts 与内容摘要 artifactsDigest', () => {
  const files: Record<string, string> = {
    '/d/entry-http.js': 'import{a}from"./chunk-AAAA.js";import("./task-7XQGD2LP.js");const s="./not-a-chunk.js";import "@zcode/services/node";',
    '/d/chunk-AAAA.js': 'export * from"./nested-ABCDEFGH.js";const a=1;',
    '/d/nested-ABCDEFGH.js': 'export {};',
    '/d/task-7XQGD2LP.js': 'export {};',
    '/d/not-a-chunk.js': 'export {};',
  };
  const exists = (p: string) => p in files;
  const read = (p: string) => files[p] ?? '';

  it('入口引用到的同目录分块计入集合：动态导入与静态导入都算，普通字符串与包名不算；分块自己引用的下级分块跟进去', () => {
    const artifacts = entryArtifacts('/d/entry-http.js', exists, read);
    expect(artifacts[0]).toBe('/d/entry-http.js');
    expect(new Set(artifacts)).toEqual(new Set([
      '/d/entry-http.js',
      '/d/chunk-AAAA.js',
      '/d/nested-ABCDEFGH.js',
      '/d/task-7XQGD2LP.js',
    ]));
  });

  it('引用到的分块已不在盘上：集合里没有它，摘要随之变化（照样判落后）', () => {
    const whole = artifactsDigest(entryArtifacts('/d/entry-http.js', exists, read), exists, read);
    const rest = { ...files };
    delete rest['/d/chunk-AAAA.js'];
    const less = artifactsDigest(entryArtifacts('/d/entry-http.js', (p) => p in rest, (p) => rest[p] ?? ''));
    expect(whole).toMatch(/^[0-9a-f]{64}$/);
    expect(less).not.toBe(whole);
  });

  it('入口缺席：集合只有入口自己，摘要为空值；分块内容变（含下级分块）→ 摘要变', () => {
    expect(entryArtifacts('/d/missing.js', exists, read)).toEqual(['/d/missing.js']);
    expect(artifactsDigest(['/d/missing.js'], exists, read)).toBeNull();
    const before = artifactsDigest(entryArtifacts('/d/entry-http.js', exists, read), exists, read);
    files['/d/chunk-AAAA.js'] = 'export const a=2;';
    expect(artifactsDigest(entryArtifacts('/d/entry-http.js', exists, read), exists, read)).not.toBe(before);
    // 只动下级分块（入口与直接分块都没变）同样看得见
    files['/d/chunk-AAAA.js'] = 'export * from"./nested-ABCDEFGH.js";const a=1;';
    const withNested = artifactsDigest(entryArtifacts('/d/entry-http.js', exists, read), exists, read);
    files['/d/nested-ABCDEFGH.js'] = 'export const n=1;';
    expect(artifactsDigest(entryArtifacts('/d/entry-http.js', exists, read), exists, read)).not.toBe(withNested);
  });
});

describe('陈旧判定 buildStatus', () => {
  const fingerprint = 'a'.repeat(64);
  const digest = 'b'.repeat(64);
  const yes = () => true;
  const no = () => false;
  const status = (stamp: string, exists = yes, current = digest) =>
    buildStatus(['/d/entry-http.js'], `${STAMP}`, fingerprint, current, exists, () => stamp);

  it('戳记两行都与现在一致 → fresh；isBuildFresh 只在此时为真', () => {
    expect(status(stampText(fingerprint, digest))).toBe('fresh');
    expect(isBuildFresh(['/d/entry-http.js'], `${STAMP}`, fingerprint, digest, yes, () => stampText(fingerprint, digest))).toBe(true);
  });

  it('产物内容变了、输入没变 → artifact-changed（只记输入指纹时判不出的那一类）', () => {
    expect(status(stampText(fingerprint, digest), yes, 'c'.repeat(64))).toBe('artifact-changed');
    expect(isBuildFresh(['/d/entry-http.js'], `${STAMP}`, fingerprint, 'c'.repeat(64), yes, () => stampText(fingerprint, digest))).toBe(false);
  });

  it('输入指纹变了 → source-changed（即使产物内容没变）', () => {
    expect(buildStatus(['/d/entry-http.js'], `${STAMP}`, 'd'.repeat(64), digest, yes, () => stampText(fingerprint, digest))).toBe('source-changed');
  });

  it('旧格式戳记（只记输入指纹一行）→ legacy-stamp：判断不了产物有没有被动过', () => {
    expect(status(`${fingerprint}\n`)).toBe('legacy-stamp');
    expect(status(fingerprint)).toBe('legacy-stamp');
  });

  it('产物缺席 / 摘要为空值 → artifact-missing；戳记缺席或读不出 → stamp-missing', () => {
    expect(status(stampText(fingerprint, digest), no)).toBe('artifact-missing');
    expect(buildStatus(['/d/entry-http.js'], `${STAMP}`, fingerprint, null, yes, () => stampText(fingerprint, digest))).toBe('artifact-missing');
    expect(status(stampText(fingerprint, digest), (p) => p !== `${STAMP}`)).toBe('stamp-missing');
    expect(buildStatus(['/d/entry-http.js'], `${STAMP}`, fingerprint, digest, yes, () => { throw new Error('ENOENT'); })).toBe('stamp-missing');
  });
});
