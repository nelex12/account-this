import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import JournalExportDialog from '../../shared/ui/JournalExportDialog';

interface JournalExportDialogContextValue {
  openJournalExport: () => void;
}

const Context = createContext<JournalExportDialogContextValue | null>(null);

export function JournalExportDialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const openJournalExport = useCallback(() => setOpen(true), []);
  const value = useMemo(() => ({ openJournalExport }), [openJournalExport]);

  return (
    <Context.Provider value={value}>
      {children}
      <JournalExportDialog open={open} onClose={() => setOpen(false)} />
    </Context.Provider>
  );
}

export function useJournalExportDialog(): JournalExportDialogContextValue {
  const context = useContext(Context);

  if (!context) {
    throw new Error(
      'useJournalExportDialog must be used inside JournalExportDialogProvider',
    );
  }

  return context;
}