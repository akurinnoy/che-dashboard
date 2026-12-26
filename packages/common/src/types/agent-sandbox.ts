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

import type { V1alpha2DevWorkspace } from '@devfile/api';

import {
  AgentSandboxErrorCode,
  AgentSandboxFailureReason,
  AgentSandboxStatus,
} from '../constants/agent-sandbox';

/**
 * The request payload to create an agent sandbox.
 */
export interface AgentSandboxCreateRequest {
  name?: string;
  providerName: string;
  /**
   * Omitted when creating an agent from a sample with an empty /sandbox and
   * no git repository to clone.
   */
  project?: {
    repositoryUrl: string;
    revision?: string;
  };
}

/**
 * The status of an agent sandbox with an optional failure reason and message.
 */
export interface AgentSandboxStatusInfo {
  status: AgentSandboxStatus;
  reason?: AgentSandboxFailureReason;
  message?: string;
}

/**
 * An agent sandbox backed by a DevWorkspace.
 */
export interface AgentSandbox {
  devWorkspace: V1alpha2DevWorkspace;
  status: AgentSandboxStatusInfo;
}

/**
 * A list of agent sandboxes.
 */
export interface AgentSandboxList {
  items: AgentSandbox[];
}

/**
 * The error payload returned by the agent sandbox API.
 */
export interface AgentSandboxErrorResponse {
  code: AgentSandboxErrorCode;
  message: string;
}
