// PURPOSE: Dry-run strategy lab. This module never sends money.
// Dry-run strategy lab. This module never sends money.
// It holds candidate strategies and ranks them by measured value.

import type { Idea } from './agent-learning.js';

export interface Strategy {
  id: string;
  name: string;
  estimatedValueUsd: number;
  risk: 'low' | 'medium' | 'high';
  requiresApproval: boolean;
}

export function rankStrategies(strategies: Strategy[]): Strategy[] {
  return [...strategies].sort((a, b) => {
    if (a.requiresApproval !== b.requiresApproval) {
      return a.requiresApproval ? 1 : -1;
    }
    return b.estimatedValueUsd - a.estimatedValueUsd;
  });
}

export function safeStrategies(strategies: Strategy[]): Strategy[] {
  return strategies.filter((strategy) => !strategy.requiresApproval);
}

export function toIdea(strategy: Strategy): Idea {
  return {
    id: strategy.id,
    title: strategy.name,
    reason: 'strategy lab candidate',
    status: 'new',
    valueUsd: strategy.estimatedValueUsd,
    triedAt: null,
  };
}
