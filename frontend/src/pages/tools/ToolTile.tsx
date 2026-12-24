import { useEffect, useState } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Divider from '@mui/material/Divider';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

import { useToolPhoto } from '../../api/tools';
import { formatUnix, getToolLocation, isIssued, type Tool } from '../../entities/toolsModel';
import StatusBadge from '../../shared/ui/StatusBadge';
import { conditionBadge } from './toolCondition';

export interface ToolTileProps {
  tool: Tool;
  onDetails?: (tool: Tool) => void;
}

export default function ToolTile({ tool, onDetails }: ToolTileProps) {
  const issued = isIssued(tool);
  const badge = conditionBadge[tool.condition];
  const photoQuery = useToolPhoto(tool.id, Boolean(tool.hasPhoto));
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!photoQuery.data) {
      setPhotoUrl(null);
      return;
    }

    const url = URL.createObjectURL(photoQuery.data);
    setPhotoUrl(url);

    return () => URL.revokeObjectURL(url);
  }, [photoQuery.data]);

  const content = (
    <CardContent sx={{ p: 0, '&:last-child': { pb: 0 } }}>
      <Box
        sx={{
          width: '100%',
          aspectRatio: '16 / 9',
          display: 'grid',
          placeItems: 'center',
          overflow: 'hidden',
          bgcolor: 'action.hover',
        }}
      >
        {photoUrl ? (
          <Box
            component="img"
            src={photoUrl}
            alt={`Фото инструмента: ${tool.name}`}
            sx={{
              display: 'block',
              width: '100%',
              height: '100%',
              objectFit: 'contain',
            }}
          />
        ) : photoQuery.isLoading ? (
          <CircularProgress size={28} />
        ) : (
          <Typography variant="body2" color="text.secondary">
            {photoQuery.isError
              ? 'Не удалось загрузить фото'
              : tool.hasPhoto
                ? 'Фото недоступно'
                : 'Фото не добавлено'}
          </Typography>
        )}
      </Box>

      <Box sx={{ height: 4, bgcolor: `${badge.color}.main` }} />

      <Stack spacing={1.5} sx={{ p: { xs: 1.5, sm: 2 } }}>
        <Stack spacing={0.75}>
          <Stack
            direction="row"
            spacing={1}
            sx={{
              alignItems: 'flex-start',
              justifyContent: 'space-between',
            }}
          >
            <Typography
              variant="h6"
              component="h3"
              sx={{
                minWidth: 0,
                fontWeight: 600,
                lineHeight: 1.3,
                overflowWrap: 'anywhere',
              }}
            >
              {tool.name}
            </Typography>

            {!tool.isActive && (
              <Chip size="small" label="Списан" sx={{ flexShrink: 0 }} />
            )}
          </Stack>

          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ overflowWrap: 'anywhere' }}
          >
            ID: {tool.id}
          </Typography>
        </Stack>

        <Stack
          direction="row"
          spacing={1}
          sx={{
            alignItems: 'center',
            flexWrap: 'wrap',
          }}
        >
          <StatusBadge {...badge} />
          <Chip
            size="small"
            label={issued ? 'На руках' : 'На месте'}
            color={issued ? 'info' : 'default'}
            variant="outlined"
          />
        </Stack>

        <Divider />

        <Stack spacing={1.25}>
          <Box>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block' }}
            >
              Местоположение
            </Typography>
            <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
              {getToolLocation(tool)}
            </Typography>
          </Box>

          <Box>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block' }}
            >
              На руках с
            </Typography>
            <Typography variant="body2">
              {tool.heldSince !== null ? formatUnix(tool.heldSince) : '—'}
            </Typography>
          </Box>

          <Box>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block' }}
            >
              Комментарий
            </Typography>
            <Typography
              variant="body2"
              sx={{
                whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
              }}
            >
              {tool.comment?.trim() || 'Нет комментария'}
            </Typography>
          </Box>
        </Stack>
      </Stack>
    </CardContent>
  );

  return (
    <Card
      variant="outlined"
      sx={{
        minWidth: 0,
        height: '100%',
        borderRadius: 2,
        overflow: 'hidden',
        bgcolor: issued ? 'action.hover' : 'background.paper',
      }}
    >
      {onDetails ? (
        <CardActionArea
          sx={{ height: '100%', alignItems: 'stretch' }}
          onClick={() => onDetails(tool)}
        >
          {content}
        </CardActionArea>
      ) : (
        content
      )}
    </Card>
  );
}
