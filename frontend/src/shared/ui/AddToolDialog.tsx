// Dialog for creating a tool: POST /api/tools (Issuer, Owner).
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
import TextField from '@mui/material/TextField';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

import { useQueryClient } from '@tanstack/react-query';

import { ApiError } from '../../api/auth';
import { queryKeys } from '../../api/queryKeys';
import { uploadToolPhoto, useCreateTool } from '../../api/tools';

export const TOOL_NAME_MAX_LENGTH = 100;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

interface AddToolDialogProps {
  open: boolean;
  onClose: () => void;
}

export default function AddToolDialog({ open, onClose }: AddToolDialogProps) {
  const [name, setName] = useState('');
  const [comment, setComment] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [createdToolId, setCreatedToolId] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [touched, setTouched] = useState(false);
  const { mutateAsync, isPending, error, reset } = useCreateTool();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (open) {
      setName('');
      setComment('');
      setPhoto(null);
      setPhotoError(null);
      setCreatedToolId(null);
      setUploadingPhoto(false);
      setTouched(false);
      reset();
    }
  }, [open, reset]);

  const trimmedName = name.trim();
  const localError =
    name.length > TOOL_NAME_MAX_LENGTH
      ? `Не более ${TOOL_NAME_MAX_LENGTH} символов`
      : touched && trimmedName.length === 0
        ? 'Введите название инструмента'
        : null;
  const serverNameError = error instanceof ApiError ? error.fieldErrors?.name?.[0] : undefined;
  const serverCommentError = error instanceof ApiError ? error.fieldErrors?.comment?.[0] : undefined;
  const generalError =
    error && !serverNameError && !serverCommentError
      ? error instanceof ApiError
        ? error.message
        : 'Не удалось добавить инструмент. Проверьте соединение'
      : null;
  const nameError = localError ?? serverNameError ?? null;
  const busy = isPending || uploadingPhoto;
  const canSubmit =
    (createdToolId !== null || (trimmedName.length > 0 && name.length <= TOOL_NAME_MAX_LENGTH)) &&
    !busy;

  const handleClose = () => {
    if (!busy) onClose();
  };

  const handlePhotoChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0] ?? null;
    event.target.value = '';
    setPhotoError(null);
    if (!next) return;
    if (!ACCEPTED_TYPES.includes(next.type)) {
      setPhoto(null);
      setPhotoError('Выберите изображение JPEG, PNG или WebP.');
      return;
    }
    if (next.size > MAX_PHOTO_BYTES) {
      setPhoto(null);
      setPhotoError('Размер файла не должен превышать 10 МиБ.');
      return;
    }
    setPhoto(next);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (!canSubmit) return;

    let toolId = createdToolId;
    if (!toolId) {
      try {
        const created = await mutateAsync({
          name: trimmedName,
          comment: comment.trim() || null,
        });
        toolId = created.id;
        setCreatedToolId(toolId);
      } catch {
        return;
      }
    }

    if (photo) {
      setUploadingPhoto(true);
      setPhotoError(null);
      try {
        await uploadToolPhoto(toolId, photo);
        await queryClient.invalidateQueries({ queryKey: queryKeys.tools });
      } catch (cause) {
        setPhotoError(
          cause instanceof Error
            ? `Инструмент создан, но фото не сохранено: ${cause.message}. Нажмите «Повторить загрузку».`
            : 'Инструмент создан, но не удалось сохранить фото. Повторите загрузку.',
        );
        setUploadingPhoto(false);
        return;
      }
      setUploadingPhoto(false);
    }
    onClose();
  };

  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!photo) {
      setPhotoPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPhotoPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  return (
    <Dialog open={open} onClose={handleClose} fullWidth maxWidth="sm">
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <DialogTitle>Добавить инструмент</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ mb: 2 }}>
            Инструмент появится в реестре вашей компании. Идентификатор
            присваивается автоматически — по нему печатается QR-наклейка.
          </DialogContentText>
          <Stack spacing={2}>
            {generalError && <Alert severity="error">{generalError}</Alert>}
            {createdToolId && (
              <Alert severity="info">
                Инструмент уже создан. Осталось сохранить выбранное фото.
              </Alert>
            )}
            <TextField
              autoFocus
              required
              label="Название"
              placeholder="Например, Дрель Bosch GSB 16 RE"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) reset();
              }}
              onBlur={() => setTouched(true)}
              error={nameError !== null}
              helperText={nameError ?? `Марка и модель · ${name.length}/${TOOL_NAME_MAX_LENGTH}`}
              disabled={busy || Boolean(createdToolId)}
              fullWidth
            />
            <TextField
              label="Комментарий"
              placeholder="Описание состояния оборудования"
              value={comment}
              onChange={(event) => {
                setComment(event.target.value);
                if (error) reset();
              }}
              error={Boolean(serverCommentError)}
              helperText={serverCommentError ?? 'Необязательное описание инструмента'}
              disabled={busy || Boolean(createdToolId)}
              multiline
              minRows={2}
              fullWidth
            />

            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>Фото инструмента</Typography>
              {photoPreviewUrl ? (
                <Box
                  component="img"
                  src={photoPreviewUrl}
                  alt="Предпросмотр фото инструмента"
                  sx={{
                    display: 'block',
                    width: '100%',
                    maxHeight: 220,
                    objectFit: 'contain',
                    borderRadius: 1.5,
                    bgcolor: 'action.hover',
                    mb: 1,
                  }}
                />
              ) : (
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                  Фото можно добавить сейчас или позже в разделе «Подробнее».
                </Typography>
              )}
              <Button component="label" variant="outlined" size="small" disabled={busy}>
                {photo ? 'Выбрать другое фото' : 'Выбрать фото'}
                <input
                  hidden
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoChange}
                />
              </Button>
              {photo && (
                <Button size="small" onClick={() => setPhoto(null)} disabled={busy} sx={{ ml: 1 }}>
                  Убрать
                </Button>
              )}
              <Typography variant="caption" color="text.secondary" sx={{ mt: 1, ml: 1 }}>
                JPEG, PNG или WebP · до 10 МиБ и 40 Мп.
              </Typography>
              {photoError && <Alert severity="error" sx={{ mt: 1 }}>{photoError}</Alert>}
            </Box>

            <DialogContentText variant="body2">
              Новый инструмент создаётся в состоянии «Исправен» и без держателя.
              Состояние и комментарий можно изменить позже в разделе «Подробнее».
            </DialogContentText>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={handleClose} disabled={busy}>Отмена</Button>
          <Button
            type="submit"
            variant="contained"
            disabled={!canSubmit}
            startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            {uploadingPhoto ? 'Загрузка фото…' : createdToolId ? 'Повторить загрузку' : 'Добавить'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
