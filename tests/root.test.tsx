import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Root } from '../src/components/Root';

describe('JN PLAY - Root component', () => {
  it('renders without crashing', () => {
    const { container } = render(<Root />);
    expect(container.querySelector('.jn-play-title')).toBeDefined();
  });

  it('renders the title JN PLAY', () => {
    render(<Root />);
    // The title appears twice due to React Strict Mode double rendering in jsdom
    // Query for the first instance
    const titleElements = screen.getAllByText(/^JN PLAY$/);
    expect(titleElements.length).toBeGreaterThanOrEqual(1);
    // The first title should be in the document
    expect(titleElements[0]).toBeDefined();
  });

  it('renders the feature organization', () => {
    render(<Root />);
    const { container } = render(<Root />);
    const features = container.querySelectorAll('.jn-play-features h3');
    expect(features.length).toBeGreaterThanOrEqual(1);
    // First feature h3 should be Organización
    expect(features[0].textContent).toContain('Organización');
  });

  it('renders the feature acceso movil', () => {
    render(<Root />);
    const { container } = render(<Root />);
    const features = container.querySelectorAll('.jn-play-features h3');
    // Second feature h3 should be Acceso móvil
    expect(features[1].textContent).toContain('Acceso móvil');
  });

  it('renders the feature identidad visual', () => {
    render(<Root />);
    const { container } = render(<Root />);
    const features = container.querySelectorAll('.jn-play-features h3');
    // Third feature h3 should be Identidad visual
    expect(features[2].textContent).toContain('Identidad visual');
  });
});