import { useMatches } from 'react-router-dom';

import { useAddToolDialog } from '../providers/AddToolDialogProvider';
import { useJournalExportDialog } from '../providers/JournalExportDialogProvider';
import { useStickersDialog } from '../providers/StickersDialogProvider';
import type { RouteHandle } from './routes';

export function useTopBar(): RouteHandle['topBar'] {
  const handle = useMatches().at(-1)?.handle as RouteHandle | undefined;

  const { openAddTool } = useAddToolDialog();
  const { openJournalExport } = useJournalExportDialog();
  const { openStickers } = useStickersDialog();

  const topBar = handle?.topBar;
  if (!topBar) return undefined;

  const { primaryAction, secondaryAction } = topBar;

  return {
    ...topBar,

    ...(primaryAction?.id === 'addTool' && {
      primaryAction: { ...primaryAction, onClick: openAddTool },
    }),

    ...(primaryAction?.id === 'exportJournal' && {
      primaryAction: { ...primaryAction, onClick: openJournalExport },
    }),

    ...(secondaryAction?.id === 'stickers' && {
      secondaryAction: {
        ...secondaryAction,
        onClick: () => openStickers(),
      },
    }),
  };
}