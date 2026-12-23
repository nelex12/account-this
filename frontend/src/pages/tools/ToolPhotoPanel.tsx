import { useEffect, useState } from 'react';

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

import {
  useDeleteToolPhoto,
  useToolPhoto,
  useUploadToolPhoto,
} from '../../api/tools';

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

interface Props {
  toolId: string;
  hasPhoto: boolean;
  editable: boolean;
}

export default function ToolPhotoPanel({ toolId, hasPhoto, editable }: Props) {
  const photoQuery = useToolPhoto(toolId, hasPhoto);
  const upload = useUploadToolPhoto();
  const remove = useDeleteToolPhoto();
  const [file, setFile] = useState<File | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const busy = upload.isPending || remove.isPending;
  const blob = photoQuery.data;
  const [imageUrl, setImageUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setImageUrl(null);
      return;
    }
    const url = URL.createObjectURL(blob);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0] ?? null;
    event.target.value = '';
    setValidationError(null);
    upload.reset();

    if (!next) return;
    if (!ACCEPTED_TYPES.includes(next.type)) {
      setValidationError('Выберите изображение JPEG, PNG или WebP.');
      return;
    }
    if (next.size > MAX_PHOTO_BYTES) {
      setValidationError('Размер файла не должен превышать 10 МиБ.');
      return;
    }
    setFile(next);
  };

  const handleUpload = async () => {
    if (!file || busy) return;
    setValidationError(null);
    try {
      await upload.mutateAsync({ id: toolId, photo: file });
      setFile(null);
    } catch {
      // The mutation error is rendered below.
    }
  };

  const handleDelete = async () => {
    if (busy) return;
    try {
      await remove.mutateAsync(toolId);
      setFile(null);
    } catch {
      // The mutation error is rendered below.
    }
  };

  const [selectedUrl, setSelectedUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setSelectedUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setSelectedUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <Stack spacing={1.5}>
      <Typography variant="subtitle2">Фото инструмента</Typography>

      {(imageUrl || selectedUrl) ? (
        <Box
          component="img"
          src={selectedUrl ?? imageUrl ?? undefined}
          alt="Фото инструмента"
          sx={{
            display: 'block',
            width: '100%',
            maxHeight: 240,
            objectFit: 'contain',
            borderRadius: 1.5,
            bgcolor: 'action.hover',
          }}
        />
      ) : (
        <Box
          sx={{
            minHeight: 112,
            display: 'grid',
            placeItems: 'center',
            border: '1px dashed',
            borderColor: 'divider',
            borderRadius: 1.5,
            bgcolor: 'action.hover',
          }}
        >
          {photoQuery.isLoading ? (
            <CircularProgress size={24} />
          ) : (
            <Typography variant="body2" color="text.secondary">
              {hasPhoto ? 'Не удалось отобразить фото' : 'Фото ещё не добавлено'}
            </Typography>
          )}
        </Box>
      )}

      {photoQuery.error && (
        <Alert severity="error">
          Не удалось загрузить фото инструмента. Попробуйте открыть карточку ещё раз.
        </Alert>
      )}
      {validationError && <Alert severity="error">{validationError}</Alert>}
      {upload.error && (
        <Alert severity="error">
          {upload.error instanceof Error ? upload.error.message : 'Не удалось сохранить фото'}
        </Alert>
      )}
      {remove.error && (
        <Alert severity="error">
          {remove.error instanceof Error ? remove.error.message : 'Не удалось удалить фото'}
        </Alert>
      )}

      {editable && (
        <Stack direction="row" spacing={1} useFlexGap>
          <Button component="label" variant="outlined" size="small" disabled={busy}>
            {hasPhoto ? 'Заменить фото' : 'Добавить фото'}
            <input
              hidden
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
            />
          </Button>
          {file && (
            <Button
              variant="contained"
              size="small"
              onClick={() => void handleUpload()}
              disabled={busy}
              startIcon={upload.isPending ? <CircularProgress size={14} color="inherit" /> : undefined}
            >
              Сохранить
            </Button>
          )}
          {hasPhoto && (
            <Button color="error" size="small" onClick={() => void handleDelete()} disabled={busy}>
              Удалить
            </Button>
          )}
        </Stack>
      )}
      <Typography variant="caption" color="text.secondary">
        JPEG, PNG или WebP · до 10 МиБ.
      </Typography>
    </Stack>
  );
}
