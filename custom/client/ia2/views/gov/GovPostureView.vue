<!-- overlay/custom/client/ia2/views/gov/GovPostureView.vue -->
<!-- 阶段 ⑥「治理姿态」页签（AGT 吸收轮 2026-10-21）：姿态对账 + 审计链 + MCP 漂移
     + 全局紧急停止。立场：治理面先讲真话——没生效就亮红，不装已治理。 -->
<script setup lang="ts">
import PostureSection from '@/custom/governance/components/PostureSection.vue'
import EmergencyStopSection from '@/custom/governance/components/EmergencyStopSection.vue'
import McpSecuritySection from '@/custom/governance/components/McpSecuritySection.vue'
// 2026-11-05 组织治理能力批：自治刻度与责任边界（AL0-AL5/三圈/双签/户口缺口）
import AutonomyScaleSection from '@/custom/governance/components/AutonomyScaleSection.vue'
// 2026-12-19 吸收 L054：判断权地图（谁拍板、边界、怎样上报）与判断负载读数（人审需求堆在哪）
import DecisionRightsSection from '@/custom/governance/components/DecisionRightsSection.vue'
import ApprovalOversightSection from '@/custom/governance/components/ApprovalOversightSection.vue'
// 2026-12-19 吸收 L056：需求自主完成率（两种需求口径并排，人工介入不超过 10 次的占比与阶段判定）
import RequirementAutonomySection from '@/custom/governance/components/RequirementAutonomySection.vue'
</script>

<template>
  <div class="gp" data-testid="gov-posture-view">
    <PostureSection />
    <AutonomyScaleSection />
    <DecisionRightsSection />
    <ApprovalOversightSection />
    <RequirementAutonomySection />
    <EmergencyStopSection />
    <McpSecuritySection />
  </div>
</template>

<style scoped lang="scss">
.gp {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  overflow-y: auto;
  height: 100%;
}
</style>
