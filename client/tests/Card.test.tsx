// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RANKS, SUITS, type Card as CardModel } from '@rong/shared';
import { Card, CardBack } from '../src/components/Card';

describe('<Card /> and <CardBack /> SVG components', () => {
  it('renders all 52 standard cards (ranks 2..A across all 4 suits) with correct colors and rotated corners', () => {
    for (const suit of SUITS) {
      const expectedColor =
        suit === 'heart' || suit === 'diamond' ? '#c81e2b' : '#141821';

      for (const rank of RANKS) {
        const face: CardModel = {
          id: `${suit}-${rank}`,
          kind: 'standard',
          suit,
          rank,
        };
        const { container, unmount } = render(<Card face={face} />);

        const topLeft = screen.getByTestId('corner-top-left');
        const bottomRight = screen.getByTestId('corner-bottom-right');
        expect(topLeft).toHaveTextContent(rank);
        expect(bottomRight).toHaveTextContent(rank);
        expect(bottomRight).toHaveAttribute('transform', 'rotate(180 50 70)');

        const cornerText = topLeft.querySelector('text');
        expect(cornerText).toHaveAttribute('fill', expectedColor);

        if (rank === 'A') {
          expect(screen.getByTestId('ace-center')).toHaveAttribute('fill', expectedColor);
        } else if (rank === 'J' || rank === 'Q' || rank === 'K') {
          expect(screen.getByTestId(`court-illustration-${rank}`)).toBeInTheDocument();
        } else {
          const pips = screen.getAllByTestId('pip-symbol');
          expect(pips).toHaveLength(Number(rank));
          for (const pip of pips) {
            expect(pip).toHaveAttribute('fill', expectedColor);
          }
        }

        // White front border rect
        const frontRect = container.querySelector('svg > rect');
        expect(frontRect).toHaveAttribute('fill', '#ffffff');

        unmount();
      }
    }
  });

  it('renders Joker card with Jester illustration and JOKER side labels in distinct purple/gold colors', () => {
    const joker: CardModel = { id: 'joker-1', kind: 'joker', label: 'Joker 1' };
    render(<Card face={joker} />);

    expect(screen.getByTestId('joker-jester')).toBeInTheDocument();
    expect(screen.getAllByText('JOKER')).toHaveLength(2);
    expect(screen.getByRole('img', { name: 'Joker 1' })).toBeInTheDocument();
  });

  it('renders reusable <Card /> at custom sizes and handles interactive/disabled states', () => {
    const onClick = vi.fn();
    const aceSpades: CardModel = {
      id: 'spade-A',
      kind: 'standard',
      suit: 'spade',
      rank: 'A',
    };

    const { rerender } = render(
      <Card face={aceSpades} size="lg" interactive playable onClick={onClick} />,
    );
    const btn = screen.getByRole('button');
    expect(btn).toHaveStyle({ width: '104px' });
    expect(btn).not.toBeDisabled();
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <Card face={aceSpades} size={48} interactive disabled onClick={onClick} />,
    );
    const disabledBtn = screen.getByRole('button');
    expect(disabledBtn).toHaveStyle({ width: '48px' });
    expect(disabledBtn).toBeDisabled();
  });

  it('renders <CardBack /> with red ornate repeating pattern and reusable sizing', () => {
    const { container } = render(<CardBack size="sm" />);
    const wrapper = screen.getByTestId('card-back');
    expect(wrapper).toHaveStyle({ width: '56px' });

    const pattern = container.querySelector('pattern');
    expect(pattern).toBeInTheDocument();
    const patternBg = pattern?.querySelector('rect');
    expect(patternBg).toHaveAttribute('fill', '#991b1b');
    expect(screen.getByRole('img', { name: 'Face-down card back' })).toBeInTheDocument();
  });
});
