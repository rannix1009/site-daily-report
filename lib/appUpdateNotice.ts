import type { UseUpdatesReturnType } from 'expo-updates';

type UpdateState = Pick<UseUpdatesReturnType,
  'currentlyRunning' | 'downloadedUpdate' | 'isUpdatePending' | 'isDownloading'
  | 'isRestarting' | 'isStartupProcedureRunning'
>;

export function getAppUpdateNotice(state: UpdateState, includeRunningUpdate: boolean) {
  const { currentlyRunning, downloadedUpdate } = state;
  if (state.isRestarting || currentlyRunning.isEmergencyLaunch) return;

  if (state.isUpdatePending && !state.isDownloading && downloadedUpdate?.type === 'new'
    && downloadedUpdate.updateId && downloadedUpdate.updateId !== currentlyRunning.updateId) {
    return { id: downloadedUpdate.updateId, kind: 'downloaded' } as const;
  }

  if (includeRunningUpdate && !state.isStartupProcedureRunning && !currentlyRunning.isEmbeddedLaunch
    && currentlyRunning.updateId) {
    return { id: currentlyRunning.updateId, kind: 'applied' } as const;
  }
}
