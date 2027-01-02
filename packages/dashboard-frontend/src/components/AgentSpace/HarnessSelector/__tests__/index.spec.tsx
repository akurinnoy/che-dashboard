/*
 * Copyright (c) 2018-2025 Red Hat, Inc.
 * This program and the accompanying materials are made
 * available under the terms of the Eclipse Public License 2.0
 * which is available at https://www.eclipse.org/legal/epl-2.0/
 *
 * SPDX-License-Identifier: EPL-2.0
 *
 * Contributors:
 *   Red Hat, Inc. - initial API and implementation
 */

import userEvent, { UserEvent } from '@testing-library/user-event';
import React from 'react';

import HarnessSelector, { Props } from '@/components/AgentSpace/HarnessSelector';
import getComponentRenderer, { screen, within } from '@/services/__mocks__/getComponentRenderer';
import { getOfferedHarnesses } from '@/services/agentSpace/catalog';

const mockOnSelect = jest.fn();

const { renderComponent } = getComponentRenderer(getComponent);

describe('HarnessSelector', () => {
  let user: UserEvent;

  beforeEach(() => {
    user = userEvent.setup();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('renders the harness section heading, the required form label, and the helper text', () => {
    renderComponent(getProps());

    const heading = screen.getByRole('heading', { level: 2, name: 'Select a Harness' });
    expect(heading).toBeInTheDocument();
    expect(heading).toHaveClass('pf-m-lg');
    const label = screen.getByText('Harness').closest('label');
    expect(label).toBeTruthy();
    expect(label?.textContent).toContain('*');
    expect(
      screen.getByText(
        'The agent CLI that runs in the sandbox. Its model keys come from an OpenShell provider your administrator manages.',
      ),
    ).toBeInTheDocument();
    // the toggle's helper text is programmatically associated: PF6 FormGroup
    // does not wire aria-describedby itself, so it is passed explicitly
    expect(screen.getByTestId('agent-harness-toggle')).toHaveAttribute(
      'aria-describedby',
      'agent-harness-helper-text',
    );
    expect(document.getElementById('agent-harness-helper-text')).toHaveTextContent(
      'The agent CLI that runs in the sandbox. Its model keys come from an OpenShell provider your administrator manages.',
    );
  });

  test('the toggle exposes its label and the required hint to assistive technology', () => {
    renderComponent(getProps());

    const toggle = screen.getByTestId('agent-harness-toggle');
    expect(toggle).toHaveAccessibleName('Harness required');
    // the button role does not support aria-required; the visually-hidden
    // hint in the FormGroup label carries the required semantics instead
    expect(toggle).not.toHaveAttribute('aria-required');
  });

  test('the toggle shows the selected harness', () => {
    renderComponent(getProps());

    expect(screen.getByTestId('agent-harness-toggle')).toHaveTextContent('OpenCode');
  });

  test('the dropdown lists exactly the harnesses it is given', async () => {
    renderComponent(getProps());

    await user.click(screen.getByTestId('agent-harness-toggle'));

    // only harnesses with a published provider are ever passed in,
    // so 'Claude' - kept in the catalog without a provider - is never offered
    const items = screen.getAllByTestId('agent-harness-item');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent('OpenCode');
    expect(menuItem(items[0])).toHaveClass('pf-m-selected');
  });

  test('selecting a harness reports it and closes the dropdown', async () => {
    renderComponent(getProps());

    await user.click(screen.getByTestId('agent-harness-toggle'));
    await user.click(menuItem(screen.getAllByTestId('agent-harness-item')[0]));

    expect(mockOnSelect).toHaveBeenCalledTimes(1);
    expect(mockOnSelect).toHaveBeenCalledWith('opencode');
    // the dropdown closes on select
    expect(screen.getByTestId('agent-harness-toggle')).toHaveAttribute('aria-expanded', 'false');
  });

  test('the toggle shows a hint and is disabled when no harnesses are offered', () => {
    renderComponent({ harnesses: [], selectedHarnessId: '', onSelect: mockOnSelect });

    const toggle = screen.getByTestId('agent-harness-toggle');
    expect(toggle).toHaveTextContent('No harnesses available');
    expect(toggle).toBeDisabled();
  });
});

function menuItem(element: HTMLElement): HTMLElement {
  return within(element).getByRole('menuitem');
}

function getProps(): Props {
  return {
    harnesses: getOfferedHarnesses(),
    selectedHarnessId: 'opencode',
    onSelect: mockOnSelect,
  };
}

function getComponent(props: Props): React.ReactElement {
  return <HarnessSelector {...props} />;
}
