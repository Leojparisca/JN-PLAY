import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StageLaunchButton } from '../src/ui/components/StageLaunchButton';

describe('Acceso a escenario', () => {
  it('abre la versión vinculada y oculta el acceso cuando falta', () => {
    const onOpen = vi.fn();
    const { rerender } = render(<StageLaunchButton onOpen={onOpen} />);
    expect(screen.queryByRole('button', { name: 'Listo para tocar' })).toBeNull();
    rerender(<StageLaunchButton versionId="version" onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Listo para tocar' }));
    expect(onOpen).toHaveBeenCalledWith('version');
  });
});
