// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import LoopCreateWizard from '@/custom/loop/components/LoopCreateWizard.vue'

const { createLoop } = vi.hoisted(() => ({ createLoop: vi.fn(async () => {}) }))
vi.mock('@/custom/loop/store/loop', () => ({ useLoopStore: () => ({ createLoop }) }))
vi.mock('@/custom/shared/components/CockpitIcon.vue', () => ({ default: { template: '<span />' } }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))

async function mountCiSweeper() {
  const wrapper = mount(LoopCreateWizard)
  await wrapper.findAll('.loop-wizard__scenario')[1]!.trigger('click')
  return wrapper
}

describe('LoopCreateWizard verification contract', () => {
  it('requires self verification and submits programmatic checks with the human gate', async () => {
    createLoop.mockClear()
    const wrapper = await mountCiSweeper()
    expect(wrapper.find('[data-testid="loop-create-submit"]').attributes('disabled')).toBeDefined()

    await wrapper.get('[data-testid="loop-goal"]').setValue('修复 CI 失败')
    await wrapper.get('[data-testid="loop-stop-condition"]').setValue('目标分支 CI 全绿')
    await wrapper.get('[data-testid="loop-verification-commands"]').setValue('npm test\nnpm run build')
    await wrapper.get('[data-testid="loop-approvers"]').setValue('alice')
    await wrapper.get('[data-testid="loop-create-submit"]').trigger('click')
    await flushPromises()

    expect(createLoop).toHaveBeenCalledWith(expect.objectContaining({
      stopCondition: '目标分支 CI 全绿',
      verificationIntent: {
        programmatic: [
          { command: 'npm test', expectedExitCode: 0, timeout: 60_000 },
          { command: 'npm run build', expectedExitCode: 0, timeout: 60_000 },
        ],
        judge: null,
        human: { gate: 'on-fail', approvers: ['alice'] },
      },
    }))
    wrapper.unmount()
  })

  it('submits an explicit independent judge configuration', async () => {
    createLoop.mockClear()
    const wrapper = await mountCiSweeper()
    await wrapper.get('[data-testid="loop-goal"]').setValue('修复 CI 失败')
    await wrapper.get('[data-testid="loop-stop-condition"]').setValue('目标分支 CI 全绿')
    await wrapper.get('[data-testid="loop-use-judge"]').setValue(true)
    await wrapper.get('[data-testid="loop-judge-model"]').setValue('reviewer-v1')
    await wrapper.get('[data-testid="loop-judge-rubric"]').setValue('correctness')
    await wrapper.get('[data-testid="loop-judge-min-score"]').setValue('0.7')
    await wrapper.get('[data-testid="loop-approvers"]').setValue('alice')
    await wrapper.get('[data-testid="loop-create-submit"]').trigger('click')
    await flushPromises()

    expect(createLoop).toHaveBeenCalledWith(expect.objectContaining({
      verificationIntent: {
        programmatic: [],
        judge: { model: 'reviewer-v1', rubric: 'correctness', minScore: 0.7 },
        human: { gate: 'on-fail', approvers: ['alice'] },
      },
    }))
    wrapper.unmount()
  })
})
