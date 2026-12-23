// What Welcome and Sign in hand the code screen: in memory only, never a route param (any link could set
// one) or storage (it holds the password). A cold open or a deep link finds nothing (docs/app.md#the-sign-up-code).

export type CodeScreenHandoff =
  /** `password`: the one just typed, which the code screen makes the account's once the code is right. */
  | { email: string; from: 'signup'; password: string }
  /** Auth refused a password sign-in for want of a confirmed address: that password is already the account's. */
  | { email: string; from: 'signin' };

let pending: CodeScreenHandoff | null = null;

export function handOffToCodeScreen(handoff: CodeScreenHandoff): void {
  pending = handoff;
}

export function readCodeScreenHandoff(): CodeScreenHandoff | null {
  return pending;
}

/** The code screen clears it as it opens, so the password doesn't outlive the screen. */
export function clearCodeScreenHandoff(): void {
  pending = null;
}
