<!-- overlay/custom/client/ia2/views/gov/GovOrgKnowledgeView.vue -->
<!-- 组织与知识（2026-10-01 单层页签重构）：原治理中心二级分区二升平级页签。
     板块=五流断点诊断（信息/决策/责任/资源/反馈+机制归因）· 板级共享知识图谱
     （结案摄取+冲突收件箱）· 决策图谱（时间线/因果链/门禁同步/双时态回放）。
     分区无内部导航（单层页签纪律）；各板块自取数、失败态自管。 -->
<script setup lang="ts">
// 2026-11-21 组织工作台批三（spec §六，设计 §5.1）：决策议程置顶＋团队面＋贡献回顾
// 三 Section——议程把「等人决定」的事项放在五流/知识/决策图谱之前（先看要拍板什么）。
import DecisionAgendaSection from '@/custom/governance/components/DecisionAgendaSection.vue'
import OutcomeTeamSection from '@/custom/governance/components/OutcomeTeamSection.vue'
import ContributionReviewSection from '@/custom/governance/components/ContributionReviewSection.vue'
import OrgDiagnosisSection from '@/custom/governance/components/OrgDiagnosisSection.vue'
import KnowledgeGraphSection from '@/custom/governance/components/KnowledgeGraphSection.vue'
import KnowledgeFactsSection from '@/custom/governance/components/KnowledgeFactsSection.vue'
import AiRepoHealthSection from '@/custom/governance/components/AiRepoHealthSection.vue'
import RuleMatrixSection from '@/custom/governance/components/RuleMatrixSection.vue'
import ContextShareSection from '@/custom/governance/components/ContextShareSection.vue'
import DecisionGraphSection from '@/custom/governance/components/DecisionGraphSection.vue'
import ExpertiseSection from './ExpertiseSection.vue'
import PrecedentSection from './PrecedentSection.vue'
// 2026-11-05 组织治理能力批：假设登记簿（到期/推翻/影响面/重评队列）
import PremiseLogSection from '@/custom/governance/components/PremiseLogSection.vue'
import { useTasksTabsText } from '../../i18n-tasks-tabs'

const tabText = useTasksTabsText()
</script>

<template>
  <div class="ia-area gov-view" data-testid="ia-tasks-panel-gov-org">
    <header class="gov-view__bar">
      <div>
        <h2 class="gov-view__title">{{ tabText.tabGovOrg }}</h2>
        <p class="gov-view__sub">决策议程 · 团队与贡献 · 五流断点诊断 · 板级知识图谱 · 决策图谱 · 协作画像 · 判例库</p>
      </div>
    </header>
    <div class="gov-view__body">
      <!-- 决策议程置顶（批三 T6）：等决定的事项先于诊断/知识/图谱呈现 -->
      <DecisionAgendaSection />
      <OutcomeTeamSection />
      <ContributionReviewSection />
      <OrgDiagnosisSection />
      <KnowledgeGraphSection />
      <!-- 代码知识事实层与知识中间层（2026-12-18 吸收 L053） -->
      <KnowledgeFactsSection />
      <!-- 代码库 AI 健康度（总分对照 80 分基线）与规则矩阵/运行事实（2026-12-19 吸收 L055） -->
      <AiRepoHealthSection />
      <RuleMatrixSection />
      <!-- 团队上下文共享与知识编译（2026-12-22 吸收 L058）：个人私享隔离、知识编译、过程索引与冷启动预演 -->
      <ContextShareSection />
      <DecisionGraphSection />
      <!-- 协作画像「谁懂什么」（2026-10-23 天猫数字员工两文吸收轮） -->
      <ExpertiseSection />
      <!-- 判例库检索（2026-10-23 挂账批 D18） -->
      <PrecedentSection />
      <PremiseLogSection />
    </div>
  </div>
</template>

<style scoped lang="scss">
.gov-view { gap: 10px; padding: 12px 16px; overflow: auto; }
.gov-view__bar { display: flex; align-items: flex-start; gap: 10px; flex-shrink: 0; }
.gov-view__title { margin: 0; font-size: 15px; font-weight: 600; }
.gov-view__sub { margin: 2px 0 0; font-size: 11.5px; color: var(--text-muted); }
.gov-view__body {
  /* D21 布局批：单列长卷→响应式两列（矮块顶对齐不拉伸，dense 回填；窄屏回落单列） */
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(440px, 1fr));
  gap: 14px;
  align-items: start;
  grid-auto-flow: row dense;
}
</style>
