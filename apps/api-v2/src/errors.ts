// App-specific errors. SDK errors are used as-is: OpenAIError from "openai",
// and dockerode's errors (plain Errors with a statusCode, see
// hasDockerStatus in sandbox/docker.client.ts).

class AppError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** A session, sandbox, container or file that doesn't exist. */
export class NotFoundError extends AppError {}

/** A Docker operation failed or Docker is in an unexpected state. */
export class DockerError extends AppError {}

/** A command or file operation inside a container failed. */
export class ContainerError extends DockerError {
  constructor(
    message: string,
    public exitCode?: number | null,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** The model run failed, stopped early or didn't converge. */
export class LLMError extends AppError {}
