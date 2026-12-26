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

import { randomBytes } from 'node:crypto';

import { V1alpha2DevWorkspace } from '@devfile/api';
import {
  AGENT_SANDBOX_PROVIDER_ATTRIBUTE,
  AGENT_SANDBOX_WORKLOAD_KIND,
  AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE,
} from '@eclipse-che/common';

export interface BuildAgentSandboxParams {
  namespace: string;
  name?: string;
  providerName: string;
  /**
   * Omitted when the sandbox starts with an empty /sandbox and no git
   * repository to clone.
   */
  project?: { repositoryUrl: string; revision?: string };
  image: string;
  started?: boolean;
}

/**
 * Generates a random, DNS-1123 compliant name for an agent sandbox
 * DevWorkspace.
 */
export function generateAgentSandboxName(): string {
  return `agent-sandbox-${randomBytes(4).toString('hex')}`;
}

/**
 * Derives a DNS-1123 compliant devfile project name from a Git repository
 * URL: takes the last path segment, strips a trailing `.git` suffix,
 * lowercases it, and replaces unsupported characters with dashes. Falls back
 * to `project` when nothing usable remains.
 */
export function toProjectName(repositoryUrl: string): string {
  const lastSegment =
    repositoryUrl
      .replace(/\/+$/, '')
      .replace(/\.git$/, '')
      .split('/')
      .pop() ?? '';
  const normalizedName = lastSegment
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    // A devfile project name must stay within the DNS-1123 label length, so
    // an over-long repository segment is truncated; the cut can expose a
    // trailing dash, which is trimmed again here.
    .slice(0, 63)
    .replace(/-+$/g, '');
  return normalizedName || 'project';
}

/**
 * Builds the DevWorkspace for an agent sandbox — workload-kind + provider
 * attributes, a single container with the cluster-configured digest-pinned
 * image, and the cloned project. A requested name is stored trimmed; a blank
 * or missing name is generated. Must stay within what the operator's webhook
 * accepts (single container component; the kind cannot change after
 * provisioning).
 */
export function buildAgentSandboxDevWorkspace(
  params: BuildAgentSandboxParams,
): V1alpha2DevWorkspace {
  const { project } = params;
  // A blank name means "generate one"; a non-blank name is stored trimmed so
  // the created DevWorkspace carries exactly the validated name.
  const trimmedName = params.name?.trim();

  return {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: {
      name: trimmedName || generateAgentSandboxName(),
      namespace: params.namespace,
    },
    spec: {
      started: params.started ?? true,
      template: {
        attributes: {
          [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: AGENT_SANDBOX_WORKLOAD_KIND,
          [AGENT_SANDBOX_PROVIDER_ATTRIBUTE]: params.providerName,
        },
        components: [
          {
            name: 'sandbox',
            container: { image: params.image },
          },
        ],
        // An absent project means an empty /sandbox: the projects entry is
        // omitted entirely rather than emitted as an empty array.
        ...(project
          ? {
              projects: [
                {
                  name: toProjectName(project.repositoryUrl),
                  git: {
                    remotes: { origin: project.repositoryUrl },
                    ...(project.revision ? { checkoutFrom: { revision: project.revision } } : {}),
                  },
                },
              ],
            }
          : {}),
      },
    },
  };
}
