import { useEffect, useState } from 'react';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

import { getJournal } from '../../api/journal';
import { getMyCompany } from '../../api/users';
import { downloadJournalWorkbook } from '../../pages/journal/journalExport';

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function JournalExportDialog({ open, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const exportJournal = async () => {
    if (busy) return;

    setBusy(true);
    setError(null);

    try {
      const rows = await getJournal('all');
      const company = await getMyCompany();
      downloadJournalWorkbook(rows, company.name);
      onClose();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Не удалось сформировать файл. Попробуйте ещё раз.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle>Экспорт журнала в Excel</DialogTitle>

      <DialogContent>
        <Stack spacing={2}>
          <DialogContentText>
            Будут выгружены все записи журнала вашей компании, доступные
            текущей учётной записи. Поиск, фильтр на экране
            не ограничивают выгрузку.
          </DialogContentText>

          <Alert severity="info">
            Книга содержит лист «Журнал операций» и лист «О сервисе»
            с описанием сервиса и сведениями о выгрузке.
          </Alert>

          <Typography variant="body2" color="text.secondary">
            Время операций отображается в локальном часовом поясе.
            Результат проверки и её код также включены в файл.
          </Typography>

          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>

      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={busy}>
          Отмена
        </Button>

        <Button
          variant="contained"
          onClick={() => void exportJournal()}
          disabled={busy}
          startIcon={
            busy ? <CircularProgress size={16} color="inherit" /> : undefined
          }
        >
          {busy ? 'Формирование…' : 'Скачать Excel'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}