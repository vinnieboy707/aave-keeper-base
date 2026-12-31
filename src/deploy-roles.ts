// PURPOSE: The role half of a deployment, as rules rather than as prose in a script.
/**
 * The role half of a deployment, as rules rather than as prose in a script.
 *
 * `owner` is a constructor argument and has no setter, so the two addresses a
 * deployment is born with are the addresses it keeps. The keeper host is the only
 * host there is, which means the deployment is signed there by the hot key — and
 * that key must end up with the operator role and never the owner role. These
 * checks are pure so the refusal that guards that can be tested directly instead
 * of inferred from a deploy log.
 */

export interface PreDeployRoles {
  /** `OWNER_ADDRESS`: the cold wallet that will own the contract. */
  ownerAddress?: string;
  /** `OPERATOR_ADDRESS`: the hot keeper key. */
  operatorAddress?: string;
  /** The address the deploy key resolves to. */
  deployer: string;
  /** True when the deploy key came from the keeper's own key material. */
  keeperKey: boolean;
}

export interface PostDeployRoles {
  onChainOwner: string;
  onChainOperator: string;
  ownerAddress: string;
  operatorAddress: string;
}

const lower = (value: string): string => value.toLowerCase();
const blank = (value: string | undefined): boolean => value === undefined || value.trim() === '';

/**
 * Everything that must be refused before a transaction is built. Each message
 * names the address it is about and why the mistake cannot be undone later.
 */
export function preDeployRoleFailures(input: PreDeployRoles): string[] {
  const failures: string[] = [];
  const { ownerAddress, operatorAddress, deployer, keeperKey } = input;

  if (blank(ownerAddress)) {
    failures.push(
      'OWNER_ADDRESS is unset. The owner is a constructor argument, so leaving it out means deploying an ' +
        'admin and payee nobody named.',
    );
  }
  if (blank(operatorAddress)) {
    failures.push(
      'OPERATOR_ADDRESS is unset. The hot keeper key must be named explicitly, and must not be the owner.',
    );
  }
  if (!blank(ownerAddress) && !blank(operatorAddress) && lower(ownerAddress!) === lower(operatorAddress!)) {
    failures.push(
      `OWNER_ADDRESS and OPERATOR_ADDRESS are the same address (${ownerAddress}). One key cannot hold both ` +
        'roles: a stolen keeper key would then own every future profit, and no later transaction can undo it.',
    );
  }
  if (
    keeperKey &&
    !blank(ownerAddress) &&
    lower(ownerAddress!) === lower(deployer)
  ) {
    failures.push(
      `the deploy key is keeper key material and OWNER_ADDRESS is its own address (${deployer}). That makes ` +
        'the hot key on the keeper host the immutable owner. Set OWNER_ADDRESS to the cold wallet; the ' +
        'deploy key keeps the operator role.',
    );
  }

  return failures;
}

/**
 * What the chain must say after the deploy. `owner()` and `operator()` are read
 * back rather than trusted from the arguments that were just sent, because the
 * constructor is the only place they are ever set.
 */
export function postDeployRoleFailures(input: PostDeployRoles): string[] {
  const failures: string[] = [];

  if (lower(input.onChainOwner) !== lower(input.ownerAddress)) {
    failures.push(`owner() is ${input.onChainOwner}, expected OWNER_ADDRESS ${input.ownerAddress}.`);
  }
  if (lower(input.onChainOperator) !== lower(input.operatorAddress)) {
    failures.push(`operator() is ${input.onChainOperator}, expected OPERATOR_ADDRESS ${input.operatorAddress}.`);
  }
  if (lower(input.onChainOwner) === lower(input.onChainOperator)) {
    failures.push('owner() and operator() are the same address.');
  }

  return failures;
}
