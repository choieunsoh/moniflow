import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(''),
}));

const { setRulePausedAction, archiveRuleAction } = vi.hoisted(() => ({
  setRulePausedAction: vi.fn(),
  archiveRuleAction: vi.fn(),
}));
vi.mock('../actions', () => ({ setRulePausedAction, archiveRuleAction }));

import { RecurringList } from './RecurringList';
import type { RuleView } from '../use-recurring';

function ruleView(id: number, name: string, paused: number): RuleView {
  return {
    id,
    name,
    day: 5,
    intervalMonths: 1,
    accountId: 1,
    categoryId: 1,
    amount: 500,
    currency: 'THB',
    rate: null,
    totalCount: null,
    startSeq: 1,
    startDate: '2026-07-05',
    lastPosted: null,
    archived: 0,
    paused,
    progress: { paid: 0, total: null, remaining: null },
    monthlyThb: 500,
  };
}

const list = (rules: RuleView[]) =>
  render(<RecurringList rules={rules} monthlyTotal={500} metaById={{}} iconSet="emoji" />);

beforeEach(() => {
  push.mockReset();
  setRulePausedAction.mockReset();
});

describe('RecurringList — pause', () => {
  it('puts a paused rule under Paused and counts only active rules', () => {
    list([ruleView(1, 'Phone', 0), ruleView(2, 'Gym', 1)]);
    const heading = screen.getByRole('heading', { name: 'Paused' });
    const section = heading.closest('details');
    expect(section).not.toBeNull();
    if (section === null) return;
    expect(within(section).getByText('Gym')).toBeInTheDocument();
    expect(within(section).queryByText('Phone')).toBeNull();
    expect(screen.getByText('1 rule')).toBeInTheDocument();
  });

  it('unticking an active rule pauses it without opening the editor', () => {
    list([ruleView(1, 'Phone', 0)]);
    const box = screen.getByRole('checkbox', { name: 'Active: Phone' });
    expect(box).toBeChecked();
    fireEvent.pointerDown(box);
    fireEvent.pointerUp(box);
    fireEvent.click(box);
    expect(setRulePausedAction).toHaveBeenCalledWith(1, true);
    expect(push).not.toHaveBeenCalled();
  });

  it('ticking a paused rule resumes it', () => {
    list([ruleView(2, 'Gym', 1)]);
    const box = screen.getByRole('checkbox', { name: 'Active: Gym' });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    expect(setRulePausedAction).toHaveBeenCalledWith(2, false);
  });
});
