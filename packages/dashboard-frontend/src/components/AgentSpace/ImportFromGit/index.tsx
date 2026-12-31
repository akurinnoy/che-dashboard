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

import {
  Alert,
  AlertVariant,
  Button,
  ButtonVariant,
  Flex,
  FlexItem,
  Form,
  FormGroup,
  FormHelperText,
  HelperText,
  HelperTextItem,
  Panel,
  PanelHeader,
  PanelMain,
  PanelMainBody,
  TextInput,
  Title,
  ValidatedOptions,
} from '@patternfly/react-core';
import { ExclamationCircleIcon } from '@patternfly/react-icons';
import React from 'react';

import { validatePublicHttpsLocation } from '@/components/AgentSpace/ImportFromGit/helpers';

const FIELD_ID = 'agent-git-repo-url';

export type Props = {
  isCreating: boolean;
  errorMessage: string | undefined;
  onCreate: (location: string) => void;
  /** Notified on every URL edit so the parent can drop a stale repo error. */
  onLocationChange: (location: string) => void;
};

type State = {
  location: string;
  validated: ValidatedOptions;
};

class AgentImportFromGit extends React.PureComponent<Props, State> {
  constructor(props: Props) {
    super(props);

    this.state = {
      location: '',
      validated: ValidatedOptions.default,
    };
  }

  private isButtonDisabled(): boolean {
    return (
      this.props.isCreating ||
      this.state.location.trim().length === 0 ||
      this.state.validated !== ValidatedOptions.success
    );
  }

  private handleCreate(): void {
    if (this.isButtonDisabled()) {
      return;
    }
    this.props.onCreate(this.state.location.trim());
  }

  private handleChange(location: string): void {
    this.setState({ location, validated: validatePublicHttpsLocation(location) });
    this.props.onLocationChange(location);
  }

  public render(): React.JSX.Element {
    const { validated } = this.state;
    const { errorMessage } = this.props;

    return (
      <Panel>
        <PanelHeader>
          <Title headingLevel="h2" size="lg">
            Import from Git
          </Title>
        </PanelHeader>
        <PanelMain>
          <PanelMainBody>
            <Form
              isHorizontal={true}
              onSubmit={e => {
                e.preventDefault();
                this.handleCreate();
              }}
            >
              <FormGroup fieldId={FIELD_ID} label="Git repo URL" isRequired={true}>
                <Flex>
                  <FlexItem
                    grow={{ default: 'grow' }}
                    style={{ maxWidth: '500px', minWidth: '70%' }}
                  >
                    <TextInput
                      id={FIELD_ID}
                      aria-label={FIELD_ID}
                      placeholder="Enter HTTPS URL"
                      validated={validated}
                      onChange={(_event, value) => this.handleChange(value)}
                    />
                  </FlexItem>
                  <FlexItem>
                    <Button
                      id="agent-create-and-open-button"
                      data-testid="agent-create-and-open-button"
                      isDisabled={this.isButtonDisabled()}
                      variant={ButtonVariant.secondary}
                      onClick={() => this.handleCreate()}
                    >
                      Create & Open
                    </Button>
                  </FlexItem>
                </Flex>
                <FormHelperText>
                  <HelperText>
                    {validated === ValidatedOptions.error ? (
                      <HelperTextItem icon={<ExclamationCircleIcon />} variant="error">
                        Only public HTTPS Git repository URLs are supported.
                      </HelperTextItem>
                    ) : (
                      <HelperTextItem>
                        {
                          "Cloned inside the agent's OpenShell sandbox on launch, in user-devspaces."
                        }
                      </HelperTextItem>
                    )}
                  </HelperText>
                </FormHelperText>
              </FormGroup>
            </Form>
            {errorMessage !== undefined && (
              <Alert
                data-testid="agent-git-repo-error"
                variant={AlertVariant.danger}
                title={errorMessage}
              />
            )}
          </PanelMainBody>
        </PanelMain>
      </Panel>
    );
  }
}

export default AgentImportFromGit;
