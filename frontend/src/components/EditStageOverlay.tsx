import GateOperations from '../pages/plant/GateOperations';
import QCLab from '../pages/plant/QCLab';
import UnloadingBay from '../pages/plant/UnloadingBay';

/** Opens a stage's edit form on top of whatever is on screen (no page change). */
export function EditStageOverlay({ stage, tripId, onDone }: { stage: string; tripId: string; onDone: () => void }) {
  const embedded = { stage, tripId, onDone };
  if (stage === 'qc_completed' || stage === 'cip_completed') return <QCLab embedded={embedded} />;
  if (stage === 'unloaded') return <UnloadingBay embedded={embedded} />;
  return <GateOperations embedded={embedded} />;
}
