import { AppIcon, Button } from '../design-system';

export function StageLaunchButton({ versionId, onOpen }: { versionId?: string | null; onOpen?: (id: string) => void }) {
  if (!versionId || !onOpen) return null;
  return <Button variant="primary" onClick={() => onOpen(versionId)}>
    <AppIcon name="play_arrow" size={18} /><span>Listo para tocar</span>
  </Button>;
}
