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

import { helpers } from '@eclipse-che/common';
import {
  Alert,
  AlertVariant,
  Breadcrumb,
  BreadcrumbItem,
  Button,
  Content,
  DescriptionList,
  DescriptionListDescription,
  DescriptionListGroup,
  DescriptionListTerm,
  Label,
  PageSection,
  PageSectionVariants,
  Spinner,
  Tab,
  Tabs,
  Title,
} from '@patternfly/react-core';
import { TrashIcon } from '@patternfly/react-icons';
import React from 'react';
import { connect, ConnectedProps } from 'react-redux';
import { Link, NavigateFunction } from 'react-router-dom';

import AgentActionModals from '@/components/AgentSpace/AgentActionModals';
import AgentEvents from '@/components/AgentSpace/AgentEvents';
import { getRepositoryUrl, getStatusLabelProps } from '@/components/AgentSpace/AgentsTable';
import DeleteAgentModal from '@/components/AgentSpace/DeleteAgentModal';
import SandboxTerminal from '@/components/AgentSpace/SandboxTerminal';
import Head from '@/components/Head';
import { isSandboxRequestable } from '@/pages/AgentSpace/Details/guards';
import styles from '@/pages/AgentSpace/Details/index.module.css';
import {
  AgentSandboxWatchHandle,
  subscribeAgentSandboxWatch,
} from '@/services/agentSpace/agentSandboxWatch';
import {
  AgentStatus,
  canStartAgent,
  canStopAgent,
  EMPTY_VALUE,
  getAgentStatus,
  getHarnessDisplayName,
} from '@/services/agentSpace/status';
import {
  deleteAgentSandbox,
  getAgentSandbox,
  startAgentSandbox,
  stopAgentSandbox,
} from '@/services/backend-client/agentSandboxApi';
import devfileApi from '@/services/devfileApi';
import { getFormattedDate } from '@/services/helpers/dates';
import {
  buildAgentSpaceDetailsTabLocation,
  buildAgentSpaceListLocation,
} from '@/services/helpers/location';
import { RootState } from '@/store';
import { selectDefaultNamespace } from '@/store/InfrastructureNamespaces/selectors';

type PendingAction = 'start' | 'stop';

/** The tabs of the agent details page; the order is the tab order. */
type AgentDetailsTab = 'overview' | 'events' | 'agent' | 'terminal';

/**
 * The Policy value the details page renders. There is no backing read: the
 * real OpenShell policy binding is deferred together with the harness
 * provider source — see the MVP contract note in
 * packages/dashboard-frontend/src/services/agentSpace/catalog.ts.
 * Exported so tests and future callers can pin the rendered value.
 */
export const DEFAULT_POLICY = 'Default (not configurable)';

// The order matches the approved design (Agent first). Tab precedence is:
// routed tabId > explicit user click > Starting auto-select > Overview
// default, so a plain visit never auto-opens an exec session.
const AGENT_DETAILS_TABS: AgentDetailsTab[] = ['agent', 'overview', 'events', 'terminal'];

const AGENT_DETAILS_TAB_TITLES: Record<AgentDetailsTab, string> = {
  overview: 'Overview',
  events: 'Events',
  agent: 'Agent',
  terminal: 'Terminal',
};

type Props = {
  navigate: NavigateFunction;
  namespace: string;
  agentName: string;
  tabId: string | undefined;
} & MappedProps;

type State = {
  devworkspace: devfileApi.DevWorkspace | undefined;
  error: string | undefined;
  deleted: boolean;
  activeTabKey: AgentDetailsTab;
  pendingAction: PendingAction | undefined;
  pendingDevworkspace: devfileApi.DevWorkspace | undefined;
  isActionPending: boolean;
  pendingDeleteDevworkspace: devfileApi.DevWorkspace | undefined;
  isDeletePending: boolean;
  deleteError: string | undefined;
};

/**
 * Reads the image reference of the sandbox container — where the backend
 * builder puts the digest-pinned sandbox image. An empty /sandbox without a
 * container image renders as an empty value.
 */
function getSandboxImage(devworkspace: devfileApi.DevWorkspace | undefined): string {
  const components = devworkspace?.spec?.template.components ?? [];
  for (const component of components) {
    const image = component.container?.image;
    if (typeof image === 'string' && image !== '') {
      return image;
    }
  }
  return EMPTY_VALUE;
}

function getCreationTime(devworkspace: devfileApi.DevWorkspace | undefined): string {
  const created = devworkspace?.metadata.creationTimestamp;
  if (!created) {
    return EMPTY_VALUE;
  }
  const createdMs = new Date(created).getTime();
  if (Number.isNaN(createdMs)) {
    return EMPTY_VALUE;
  }
  return getFormattedDate(createdMs);
}

/**
 * The flag-off gate lives on the route (AgentSpaceGate), which unmounts this
 * page when the feature is turned off — including on mid-session flips.
 */
export class AgentSpaceDetails extends React.PureComponent<Props, State> {
  state: State = {
    devworkspace: undefined,
    error: undefined,
    deleted: false,
    activeTabKey: this.getActiveTabKey(),
    pendingAction: undefined,
    pendingDevworkspace: undefined,
    isActionPending: false,
    pendingDeleteDevworkspace: undefined,
    isDeletePending: false,
    deleteError: undefined,
  };

  private watchHandle: AgentSandboxWatchHandle | undefined;
  private isUnmounted = false;
  /** Whether the watch already delivered a live update; once true, the initial fetch result is stale and ignored. */
  private watchDeliveredUpdate = false;
  /**
   * Whether the user explicitly chose a tab during this visit. The Starting
   * default may select the Agent tab only until the user makes that choice.
   */
  private hasExplicitTabSelection = false;
  /**
   * Request tokens of the in-flight lifecycle requests. Each confirmation
   * captures the current value and a cancel invalidates it; a resolution is
   * only allowed to touch the page while the captured token is still the
   * latest one, so a promise settling after a cancel or a newer attempt
   * cannot navigate away, close a reopened modal, or write its error.
   */
  private deleteRequestToken = 0;
  private actionRequestToken = 0;
  /** Identifies the latest agent fetch so a stale response cannot write a newer agent's page. */
  private fetchRequestToken = 0;

  public componentDidMount(): void {
    this.subscribeWatch();
    this.fetchAgentSandbox();
  }

  private subscribeWatch(): void {
    const { namespace, agentName } = this.props;
    this.watchHandle = subscribeAgentSandboxWatch(
      namespace,
      agentName,
      devworkspace => {
        if (this.props.namespace !== namespace || this.props.agentName !== agentName) {
          return;
        }
        this.watchDeliveredUpdate = true;
        const hasExplicitTabSelection = this.hasExplicitTabSelection;
        const routedTab = this.getRoutedTab();
        this.setState(previous => ({
          devworkspace,
          error: undefined,
          activeTabKey: this.activeTabKeyFor(
            devworkspace,
            previous.activeTabKey,
            this.derivePreviousStatus(previous.devworkspace),
            hasExplicitTabSelection,
            routedTab,
          ),
        }));
      },
      () => {
        if (this.props.namespace !== namespace || this.props.agentName !== agentName) {
          return;
        }
        this.watchDeliveredUpdate = true;
        this.setState({ deleted: true });
      },
    );
  }

  private fetchAgentSandbox(): void {
    const { namespace, agentName } = this.props;
    const requestToken = ++this.fetchRequestToken;
    getAgentSandbox(namespace, agentName)
      .then(devworkspace => {
        if (
          this.isUnmounted ||
          this.watchDeliveredUpdate ||
          this.fetchRequestToken !== requestToken
        ) {
          return;
        }
        const hasExplicitTabSelection = this.hasExplicitTabSelection;
        const routedTab = this.getRoutedTab();
        this.setState(previous => ({
          devworkspace,
          error: undefined,
          activeTabKey: this.activeTabKeyFor(
            devworkspace,
            previous.activeTabKey,
            this.derivePreviousStatus(previous.devworkspace),
            hasExplicitTabSelection,
            routedTab,
          ),
        }));
      })
      .catch(e => {
        if (
          this.isUnmounted ||
          this.watchDeliveredUpdate ||
          this.fetchRequestToken !== requestToken
        ) {
          return;
        }
        this.setState({ error: helpers.errors.getMessage(e) });
      });
  }

  public componentDidUpdate(prevProps: Props): void {
    const agentChanged =
      prevProps.namespace !== this.props.namespace || prevProps.agentName !== this.props.agentName;
    if (agentChanged) {
      this.hasExplicitTabSelection = false;
      this.watchDeliveredUpdate = false;
      this.actionRequestToken++;
      this.deleteRequestToken++;
      this.watchHandle?.unsubscribe();
      this.subscribeWatch();
      this.fetchAgentSandbox();
      this.setState({
        devworkspace: undefined,
        error: undefined,
        deleted: false,
        activeTabKey: this.getActiveTabKey(),
        pendingAction: undefined,
        pendingDevworkspace: undefined,
        isActionPending: false,
        pendingDeleteDevworkspace: undefined,
        isDeletePending: false,
        deleteError: undefined,
      });
      return;
    }
    if (prevProps.tabId !== this.props.tabId) {
      this.hasExplicitTabSelection = this.getRoutedTab() !== undefined;
      const current = this.getActiveTabKey();
      this.setState({
        activeTabKey: this.state.devworkspace
          ? this.activeTabKeyForRouteChange(this.state.devworkspace, current)
          : current,
      });
    }
  }

  public componentWillUnmount(): void {
    this.isUnmounted = true;
    this.watchHandle?.unsubscribe();
  }

  private getRoutedTab(): AgentDetailsTab | undefined {
    return AGENT_DETAILS_TABS.find(tab => tab === this.props.tabId);
  }

  private getActiveTabKey(): AgentDetailsTab {
    return this.getRoutedTab() ?? 'overview';
  }

  /** The derived status of a DevWorkspace, or undefined when none is loaded. */
  private derivePreviousStatus(
    devworkspace: devfileApi.DevWorkspace | undefined,
  ): AgentStatus | undefined {
    return devworkspace ? getAgentStatus(devworkspace, undefined).status : undefined;
  }

  /**
   * The tab to show after a DevWorkspace update, by precedence: a routed tab
   * or an explicit user choice keeps the current tab; otherwise a Starting
   * sandbox selects Agent only when the previous status was Stopped, Failed,
   * or unknown — a Running -> Starting transient keeps the current tab.
   * Stopped and Failed intentionally land on Overview: only Starting
   * auto-selects the Agent tab.
   *
   * The Starting auto-select is presentation-layer only: the URL is not
   * rewritten, so the URL remains the source of truth. The Overview frame
   * rendered before the Starting status arrives is intentional.
   */
  private activeTabKeyFor(
    devworkspace: devfileApi.DevWorkspace,
    current: AgentDetailsTab,
    previousStatus: AgentStatus | undefined,
    hasExplicitTabSelection: boolean,
    routedTab: AgentDetailsTab | undefined,
  ): AgentDetailsTab {
    if (hasExplicitTabSelection || routedTab !== undefined) {
      return current;
    }
    const nextStatus = getAgentStatus(devworkspace, undefined).status;
    if (nextStatus !== 'Starting') {
      return 'overview';
    }
    return previousStatus === 'Stopped' ||
      previousStatus === 'Failed' ||
      previousStatus === undefined
      ? 'agent'
      : current;
  }

  /**
   * Tab default for a route change rather than a status update. A bare route
   * keeps the default precedence: a Starting sandbox shows the Agent tab.
   */
  private activeTabKeyForRouteChange(
    devworkspace: devfileApi.DevWorkspace,
    current: AgentDetailsTab,
  ): AgentDetailsTab {
    if (this.hasExplicitTabSelection || this.getRoutedTab() !== undefined) {
      return current;
    }
    return getAgentStatus(devworkspace, undefined).status === 'Starting' ? 'agent' : 'overview';
  }

  private handleTabClick(eventKey: string | number): void {
    const tab = AGENT_DETAILS_TABS.find(candidate => candidate === eventKey);
    if (!tab) {
      return;
    }
    if (tab === this.state.activeTabKey) {
      return;
    }
    this.hasExplicitTabSelection = true;
    this.props.navigate(
      buildAgentSpaceDetailsTabLocation(this.props.namespace, this.props.agentName, tab),
    );
    this.setState({ activeTabKey: tab });
  }

  private requestAction(action: PendingAction): void {
    if (!isSandboxRequestable(this.state.devworkspace)) {
      return;
    }
    this.setState({ pendingAction: action, pendingDevworkspace: this.state.devworkspace });
  }

  private cancelAction(): void {
    this.actionRequestToken++;
    this.setState({
      pendingAction: undefined,
      pendingDevworkspace: undefined,
      isActionPending: false,
    });
  }

  private confirmAction(): void {
    const { namespace, agentName } = this.props;
    const { pendingAction, devworkspace } = this.state;
    if (pendingAction === undefined) {
      return;
    }
    // The status may have flipped while the confirmation was open, so the
    // action is re-validated against the current DevWorkspace before dispatch.
    if (!isSandboxRequestable(devworkspace)) {
      this.cancelAction();
      return;
    }
    const status = getAgentStatus(devworkspace, undefined).status;
    if (
      (pendingAction === 'start' && !canStartAgent(status)) ||
      (pendingAction === 'stop' && !canStopAgent(status))
    ) {
      this.cancelAction();
      return;
    }

    const requestToken = ++this.actionRequestToken;
    const requestTarget = { namespace, agentName };
    this.setState({ isActionPending: true });
    const request =
      pendingAction === 'start'
        ? startAgentSandbox(namespace, agentName)
        : stopAgentSandbox(namespace, agentName);
    request
      .then(updated => {
        if (
          this.isUnmounted ||
          this.actionRequestToken !== requestToken ||
          this.props.namespace !== requestTarget.namespace ||
          this.props.agentName !== requestTarget.agentName
        ) {
          return;
        }
        const hasExplicitTabSelection = this.hasExplicitTabSelection;
        const routedTab = this.getRoutedTab();
        this.setState(previous => ({
          devworkspace: updated,
          pendingAction: undefined,
          pendingDevworkspace: undefined,
          isActionPending: false,
          error: undefined,
          activeTabKey: this.activeTabKeyFor(
            updated,
            previous.activeTabKey,
            this.derivePreviousStatus(previous.devworkspace),
            hasExplicitTabSelection,
            routedTab,
          ),
        }));
      })
      .catch(e => {
        if (
          this.isUnmounted ||
          this.actionRequestToken !== requestToken ||
          this.props.namespace !== requestTarget.namespace ||
          this.props.agentName !== requestTarget.agentName
        ) {
          return;
        }
        this.setState({
          pendingAction: undefined,
          pendingDevworkspace: undefined,
          isActionPending: false,
          error: helpers.errors.getMessage(e),
        });
      });
  }

  private requestDelete(): void {
    if (!isSandboxRequestable(this.state.devworkspace)) {
      return;
    }
    this.setState({ pendingDeleteDevworkspace: this.state.devworkspace, deleteError: undefined });
  }

  private cancelDelete(): void {
    this.deleteRequestToken++;
    this.setState({
      pendingDeleteDevworkspace: undefined,
      isDeletePending: false,
      deleteError: undefined,
    });
  }

  private confirmDelete(skipCleanup: boolean): void {
    const { namespace, agentName } = this.props;
    // The sandbox may have disappeared while the confirmation was open.
    if (!isSandboxRequestable(this.state.devworkspace)) {
      this.cancelDelete();
      return;
    }
    const requestToken = ++this.deleteRequestToken;
    const requestTarget = { namespace, agentName };
    this.setState({ isDeletePending: true, deleteError: undefined });
    deleteAgentSandbox(namespace, agentName, skipCleanup)
      .then(() => {
        if (
          this.isUnmounted ||
          this.deleteRequestToken !== requestToken ||
          this.props.namespace !== requestTarget.namespace ||
          this.props.agentName !== requestTarget.agentName
        ) {
          return;
        }
        this.setState({
          pendingDeleteDevworkspace: undefined,
          isDeletePending: false,
          deleteError: undefined,
        });
        this.props.navigate(buildAgentSpaceListLocation());
      })
      .catch(e => {
        if (
          this.isUnmounted ||
          this.deleteRequestToken !== requestToken ||
          this.props.namespace !== requestTarget.namespace ||
          this.props.agentName !== requestTarget.agentName
        ) {
          return;
        }
        this.setState({ isDeletePending: false, deleteError: helpers.errors.getMessage(e) });
      });
  }

  public render(): React.ReactElement {
    const { agentName } = this.props;
    const { deleted } = this.state;

    if (deleted) {
      return (
        <>
          <Head pageName="Agent Details" />
          <PageSection>
            <Alert
              data-testid="agent-details-deleted"
              variant={AlertVariant.danger}
              title={`The agent '${agentName}' no longer exists.`}
              actionLinks={
                <Button
                  variant="link"
                  onClick={() => this.props.navigate(buildAgentSpaceListLocation())}
                >
                  Back to agents
                </Button>
              }
            />
          </PageSection>
        </>
      );
    }

    const { devworkspace, error, activeTabKey } = this.state;
    const status = getAgentStatus(devworkspace, undefined);
    const isStaleNamespace =
      Boolean(this.props.defaultNamespace) && this.props.namespace !== this.props.defaultNamespace;

    return (
      <>
        <Head pageName="Agent Details" />
        <PageSection>
          <Breadcrumb data-testid="agent-details-breadcrumb">
            <BreadcrumbItem
              render={({ className }) => (
                <Link className={className} to={buildAgentSpaceListLocation()}>
                  Agents
                </Link>
              )}
            />
            <BreadcrumbItem
              isActive={true}
              render={({ className, ariaCurrent }) => (
                <span
                  className={[className, styles.currentCrumb].filter(Boolean).join(' ')}
                  aria-current={ariaCurrent}
                >
                  {agentName}
                </span>
              )}
            />
          </Breadcrumb>
          <div className={styles.headerTitle}>
            <Title headingLevel="h1">{agentName}</Title>
            <Label {...getStatusLabelProps(status.status)} data-testid="agent-details-status-badge">
              {status.label}
            </Label>
          </div>
          {status.reason ? <div data-testid="agent-status-reason">{status.reason}</div> : null}
          {isStaleNamespace ? (
            <Alert
              data-testid="agent-details-stale"
              isInline
              variant={AlertVariant.info}
              title="Live updates are unavailable for this namespace. The content may be stale."
            />
          ) : null}
          {error !== undefined ? (
            <Alert data-testid="agent-details-error" variant={AlertVariant.danger} title={error} />
          ) : null}
          <div>
            {canStartAgent(status.status) ? (
              <>
                <Button
                  data-testid="agent-details-start-button"
                  variant="secondary"
                  isDisabled={!devworkspace}
                  onClick={() => this.requestAction('start')}
                >
                  Start
                </Button>{' '}
              </>
            ) : null}
            <Button
              data-testid="agent-details-stop-button"
              variant="secondary"
              isDisabled={!devworkspace || !canStopAgent(status.status)}
              onClick={() => this.requestAction('stop')}
            >
              Stop
            </Button>{' '}
            <Button
              data-testid="agent-details-delete-button"
              variant="secondary"
              isDanger
              icon={<TrashIcon />}
              isDisabled={!devworkspace}
              onClick={() => this.requestDelete()}
            >
              Delete
            </Button>
          </div>
        </PageSection>
        <PageSection variant={PageSectionVariants.default}>
          <Tabs
            activeKey={activeTabKey}
            onSelect={(_event, eventKey) => this.handleTabClick(eventKey)}
          >
            {AGENT_DETAILS_TABS.map(tab => (
              <Tab key={tab} eventKey={tab} title={AGENT_DETAILS_TAB_TITLES[tab]}>
                {this.renderTabContent(tab, status.status)}
              </Tab>
            ))}
          </Tabs>
        </PageSection>
        <AgentActionModals
          action={this.state.pendingAction}
          devworkspace={this.state.pendingDevworkspace}
          isPending={this.state.isActionPending}
          onCancel={() => this.cancelAction()}
          onConfirm={() => this.confirmAction()}
        />
        <DeleteAgentModal
          devworkspace={this.state.pendingDeleteDevworkspace}
          isPending={this.state.isDeletePending}
          error={this.state.deleteError}
          onCancel={() => this.cancelDelete()}
          onDelete={skipCleanup => this.confirmDelete(skipCleanup)}
        />
      </>
    );
  }

  private renderTabContent(tab: AgentDetailsTab, status: AgentStatus): React.ReactNode {
    if (status === 'Starting' && tab !== 'events') {
      // the events tab keeps its real content while starting: the user
      // watching a provisioning sandbox needs the event timeline most
      return tab === this.state.activeTabKey ? this.renderStartingPanel() : null;
    }
    switch (tab) {
      case 'overview':
        return this.renderOverviewTab();
      case 'events':
        return (
          <AgentEvents
            namespace={this.props.namespace}
            agentName={this.props.agentName}
            devWorkspaceUid={this.state.devworkspace?.metadata.uid}
          />
        );
      case 'agent':
        /*
         * Both interactive tabs run through the same exec relay and the same
         * terminal component; only the command differs. The Agent tab runs the
         * harness TUI, the Terminal tab a plain /bin/sh.
         *
         * Known-open decisions for this wiring:
         * - The PTY is ephemeral per connection: a reconnect starts a fresh
         *   PTY and the scrollback of the previous session is not persisted,
         *   because keeping the process alive between connections would
         *   require a session broker that does not exist yet.
         * - Session persistence and a tmux-based attach are deferred until
         *   that need is confirmed against real usage.
         * - Any attach mechanism built into the sandbox image is owned
         *   outside the dashboard, which only speaks the exec relay protocol.
         * - Concurrent-session semantics (a pause-agent affordance and a
         *   read-only mode for a second viewer) are a tracked follow-up; for
         *   now each connection gets its own independent session.
         * - The security review of the authentication and authorization
         *   path behind the relay is pending and is a known-open item.
         */
        return this.renderInteractiveTerminal('agent');
      case 'terminal':
        return this.renderInteractiveTerminal('terminal');
      default: {
        const exhaustiveCheck: never = tab;
        return exhaustiveCheck;
      }
    }
  }

  /**
   * The terminal opens its exec session on mount, so it renders only while
   * its tab is active: opening the tab starts the session and switching away
   * closes it. Until then no session is opened, which keeps the per-user
   * session budget and the lazy terminal chunk untouched.
   */
  private renderInteractiveTerminal(tab: 'agent' | 'terminal'): React.ReactNode {
    if (this.state.activeTabKey !== tab) {
      return null;
    }
    if (this.state.devworkspace === undefined) {
      if (this.state.error !== undefined) {
        return (
          <Alert
            data-testid="agent-terminal-error"
            variant={AlertVariant.danger}
            title="The agent could not be loaded."
          >
            {this.state.error}
          </Alert>
        );
      }
      return <Spinner data-testid="agent-terminal-loading" aria-label="Loading agent" />;
    }
    return (
      <SandboxTerminal
        namespace={this.props.namespace}
        agentName={this.props.agentName}
        command={tab === 'agent' ? 'agent' : 'shell'}
      />
    );
  }

  /**
   * The minimal Starting state: a single panel in the tab content area
   * while the sandbox provisions — no state machine and no fake progress
   * steps, just the spinner and the copy naming the sandbox.
   */
  private renderStartingPanel(): React.ReactElement {
    const sandboxName = this.state.devworkspace?.metadata.name ?? this.props.agentName;
    return (
      <div className={styles.startingPanel} data-testid="agent-starting-panel" role="status">
        {/* decorative next to the visible heading below */}
        <Spinner size="lg" aria-hidden="true" />
        <Title headingLevel="h2" data-testid="agent-starting-headline">
          Creating OpenShell sandbox
        </Title>
        <Content component="p" data-testid="agent-starting-progress">
          Creating OpenShell sandbox {sandboxName} via gateway...
        </Content>
      </div>
    );
  }

  private renderOverviewTab(): React.ReactElement {
    const { devworkspace } = this.state;
    const image = getSandboxImage(devworkspace);

    return (
      <DescriptionList isHorizontal>
        <DescriptionListGroup>
          <DescriptionListTerm>Repository</DescriptionListTerm>
          <DescriptionListDescription>
            {devworkspace ? getRepositoryUrl(devworkspace) : EMPTY_VALUE}
          </DescriptionListDescription>
        </DescriptionListGroup>
        <DescriptionListGroup>
          <DescriptionListTerm>Harness</DescriptionListTerm>
          <DescriptionListDescription>
            {devworkspace ? getHarnessDisplayName(devworkspace) : EMPTY_VALUE}
          </DescriptionListDescription>
        </DescriptionListGroup>
        <DescriptionListGroup>
          <DescriptionListTerm>Sandbox name</DescriptionListTerm>
          <DescriptionListDescription>
            {devworkspace?.metadata.name ?? EMPTY_VALUE}
          </DescriptionListDescription>
        </DescriptionListGroup>
        <DescriptionListGroup>
          <DescriptionListTerm>Image digest</DescriptionListTerm>
          <DescriptionListDescription>
            {image === EMPTY_VALUE ? image : <code className={styles.imageDigest}>{image}</code>}
          </DescriptionListDescription>
        </DescriptionListGroup>
        <DescriptionListGroup>
          <DescriptionListTerm>Policy</DescriptionListTerm>
          <DescriptionListDescription data-testid="agent-policy-value">
            {DEFAULT_POLICY}
            <Content component="small" data-testid="agent-policy-note">
              The policy is admin-owned and cannot be edited here.
            </Content>
          </DescriptionListDescription>
        </DescriptionListGroup>
        <DescriptionListGroup>
          <DescriptionListTerm>Creation time</DescriptionListTerm>
          <DescriptionListDescription>{getCreationTime(devworkspace)}</DescriptionListDescription>
        </DescriptionListGroup>
      </DescriptionList>
    );
  }
}

const mapStateToProps = (state: RootState) => ({
  defaultNamespace: selectDefaultNamespace(state).name,
});

const connector = connect(mapStateToProps);

type MappedProps = ConnectedProps<typeof connector>;

export default connector(AgentSpaceDetails);
