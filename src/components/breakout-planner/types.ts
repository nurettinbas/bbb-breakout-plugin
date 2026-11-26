export interface BreakoutPlannerProps {
  pluginUuid: string;
  pluginName: string;
}

export type PlannerStatus = 'idle' | 'loading' | 'ready' | 'starting' | 'started' | 'error';
