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

import { fireEvent, render, screen } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import React from 'react';

import AgentSamplesList from '@/components/AgentSpace/SamplesList';
import { AGENT_SAMPLES } from '@/services/agentSpace/catalog';

describe('AgentSamplesList', () => {
  let onSampleClick: jest.Mock;

  function renderComponent(props: { isCreating?: boolean } = {}): void {
    const { isCreating = false } = props;
    render(
      <AgentSamplesList
        samples={AGENT_SAMPLES}
        isCreating={isCreating}
        onSampleClick={onSampleClick}
      />,
    );
  }

  beforeEach(() => {
    onSampleClick = jest.fn();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('renders the panel title and the sample title as headings', () => {
    renderComponent();
    const sectionHeading = screen.getByRole('heading', { level: 2, name: 'Select a Sample' });
    expect(sectionHeading).toBeInTheDocument();
    expect(sectionHeading).toHaveClass('pf-m-lg');
    expect(
      screen.getByRole('heading', { level: 3, name: 'Universal Developer Agent Image' }),
    ).toBeInTheDocument();
  });

  test('renders the neutral sample-section subtitle', () => {
    renderComponent();
    expect(screen.getByText('Select a sample to create an agent.')).toBeInTheDocument();
    expect(screen.queryByText('Select a sample to create your first agent.')).toBeNull();
  });

  test('renders the sample description', () => {
    renderComponent();
    expect(
      screen.getByText(
        'An agent on the Universal Developer Image with an empty /sandbox. No repository is cloned.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/no repository/i)).toBeInTheDocument();
  });

  test('renders an icon in the sample card title', () => {
    renderComponent();
    const card = screen.getByTestId('agent-sample-card');
    const title = card.querySelector('.pf-v6-c-card__title');
    expect(title).toBeTruthy();
    expect(title?.querySelector('svg')).toBeTruthy();
  });

  test('clicking the sample card calls onSampleClick with the sample', () => {
    renderComponent();
    fireEvent.click(screen.getByTestId('agent-sample-card'));
    expect(onSampleClick).toHaveBeenCalledTimes(1);
    expect(onSampleClick).toHaveBeenCalledWith(AGENT_SAMPLES[0]);
    expect(AGENT_SAMPLES[0].location).toBeUndefined();
  });

  test('renders a visible CTA affordance that activates the sample', () => {
    renderComponent();

    const cta = screen.getByTestId('agent-sample-card-cta');
    expect(cta).toBeVisible();
    expect(cta).toHaveTextContent('Create agent');
    expect(cta).not.toHaveClass('pf-m-disabled');
    expect(cta.tagName).toBe('SPAN');
    expect(cta).toHaveAttribute('aria-hidden', 'true');
    // a plain span is not tabbable; a negative tabindex would keep it
    // script-focusable and contradict the aria-hidden intent
    expect(cta).not.toHaveAttribute('tabindex');
    expect(cta.closest('.pf-v6-screen-reader')).toBeNull();

    fireEvent.click(cta);
    expect(onSampleClick).toHaveBeenCalledTimes(1);
    expect(onSampleClick).toHaveBeenCalledWith(AGENT_SAMPLES[0]);
  });

  test('renders the CTA with a real outlined border, not only the PF pseudo-element', () => {
    renderComponent();

    const cta = screen.getByTestId('agent-sample-card-cta');
    expect(cta).toHaveClass('sampleCta');

    const cssPath = path.join(__dirname, '..', 'index.module.css');
    const css = fs.existsSync(cssPath) ? fs.readFileSync(cssPath, 'utf-8') : '';
    const rule = /\.sampleCta[^{]*\{[^}]*\}/.exec(css)?.[0] ?? '';
    expect(rule).toMatch(/border:\s*[^;]+;/);
  });

  test('renders a real card border because the PF clickable-action border is screen-reader-hidden', () => {
    renderComponent();

    const card = screen.getByTestId('agent-sample-card');
    expect(card).toHaveClass('pf-v6-c-card');
    expect(card).toHaveClass('pf-m-clickable');
    expect(card).not.toHaveClass('pf-m-plain');
    expect(card).toHaveClass('sampleCard');

    // PF v6 paints a clickable card's border on the clickable action's ::before.
    // isHidden makes that action screen-reader-only, so the border would be
    // invisible; the app restores a real border on the card itself.
    const clickableAction = card.querySelector('.pf-v6-c-card__clickable-action');
    expect(clickableAction).not.toBeNull();
    expect(clickableAction).toHaveClass('pf-v6-screen-reader');

    const cssPath = path.join(__dirname, '..', 'index.module.css');
    const css = fs.readFileSync(cssPath, 'utf-8');
    const rule = /\.sampleCard[^{]*\{[^}]*\}/.exec(css)?.[0] ?? '';
    expect(rule).toMatch(
      /border:\s*var\(--pf-v6-c-card--BorderWidth\)\s+var\(--pf-v6-c-card--BorderStyle\)\s+var\(--pf-v6-c-card--BorderColor\)/,
    );
  });

  test('exposes exactly one keyboard activation control per card', () => {
    renderComponent();

    const card = screen.getByTestId('agent-sample-card');
    expect(card).toHaveAttribute('role', 'button');
    expect(card).toHaveAttribute('tabindex', '0');

    // the PF clickable action stays in the DOM for the card semantics but is
    // inert: no second tab stop and no duplicate AT control
    const clickableAction = card.querySelector('.pf-v6-c-card__clickable-action');
    expect(clickableAction).not.toBeNull();
    expect(clickableAction).toHaveAttribute('tabindex', '-1');
    expect(clickableAction).toHaveAttribute('aria-hidden', 'true');

    // the visible CTA is a mouse affordance only
    expect(screen.getByTestId('agent-sample-card-cta')).not.toHaveAttribute('tabindex');
  });

  test('pressing Enter on the sample card calls onSampleClick', () => {
    renderComponent();
    fireEvent.keyDown(screen.getByTestId('agent-sample-card'), { key: 'Enter' });
    expect(onSampleClick).toHaveBeenCalledWith(AGENT_SAMPLES[0]);
  });

  test('pressing Space on the sample card calls onSampleClick', () => {
    renderComponent();
    fireEvent.keyDown(screen.getByTestId('agent-sample-card'), { key: ' ' });
    expect(onSampleClick).toHaveBeenCalledWith(AGENT_SAMPLES[0]);
  });

  test('does not call onSampleClick while creating', () => {
    renderComponent({ isCreating: true });
    const card = screen.getByTestId('agent-sample-card');
    fireEvent.click(card);
    fireEvent.click(screen.getByTestId('agent-sample-card-cta'));
    fireEvent.keyDown(card, { key: 'Enter' });
    expect(onSampleClick).not.toHaveBeenCalled();
  });

  test('renders the sample card as disabled while creating', () => {
    renderComponent({ isCreating: true });
    const card = screen.getByTestId('agent-sample-card');
    expect(card).toHaveClass('pf-m-disabled');
    expect(card).toHaveAttribute('aria-disabled', 'true');
    // the visible CTA mirrors the disabled look; the card carries the semantics
    expect(screen.getByTestId('agent-sample-card-cta')).toHaveClass('pf-m-disabled');
  });

  test('labels the card with its title and describes it with the description', () => {
    renderComponent();

    const card = screen.getByTestId('agent-sample-card');
    expect(card).not.toHaveAttribute('aria-label');
    expect(card).toHaveAttribute(
      'aria-labelledby',
      'agent-sample-card-universal-developer-agent-title',
    );
    expect(card).toHaveAttribute(
      'aria-describedby',
      'agent-sample-card-universal-developer-agent-description',
    );
    expect(card).toHaveAccessibleName('Universal Developer Agent Image');
    expect(card).toHaveAccessibleDescription(
      'An agent on the Universal Developer Image with an empty /sandbox. No repository is cloned.',
    );
  });

  test('labels the hidden clickable action with the card title', () => {
    renderComponent();

    const card = screen.getByTestId('agent-sample-card');
    const clickableAction = card.querySelector('.pf-v6-c-card__clickable-action');
    expect(clickableAction).not.toBeNull();
    expect(clickableAction).toHaveAttribute(
      'aria-labelledby',
      'agent-sample-card-universal-developer-agent-title',
    );
    // the label target is the title element, not the whole card
    expect(
      card.querySelector('#agent-sample-card-universal-developer-agent-title'),
    ).toHaveTextContent('Universal Developer Agent');
  });
});
