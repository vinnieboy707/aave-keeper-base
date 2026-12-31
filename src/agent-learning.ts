// PURPOSE: Scaffold for a learning log. This module does not move money.
// Scaffold for a learning log. This module does not move money.
// It records ideas, results and reasons in a simple JSON shape.

export type IdeaStatus = 'new' | 'tried' | 'kept' | 'dropped';

export interface Idea {
  id: string;
  title: string;
  reason: string;
  status: IdeaStatus;
  valueUsd: number;
  triedAt: string | null;
}

export interface LearningLog {
  ideas: Idea[];
}

export function newLog(): LearningLog {
  return { ideas: [] };
}

export function addIdea(log: LearningLog, idea: Idea): LearningLog {
  return { ideas: [...log.ideas, idea] };
}

export function markIdea(
  log: LearningLog,
  id: string,
  status: IdeaStatus,
  valueUsd: number,
  triedAt: string,
): LearningLog {
  return {
    ideas: log.ideas.map((idea) =>
      idea.id === id ? { ...idea, status, valueUsd, triedAt } : idea,
    ),
  };
}

export function bestIdeas(log: LearningLog, limit: number): Idea[] {
  return [...log.ideas]
    .filter((idea) => idea.status === 'kept')
    .sort((a, b) => b.valueUsd - a.valueUsd)
    .slice(0, limit);
}

export function droppedIdeas(log: LearningLog): Idea[] {
  return log.ideas.filter((idea) => idea.status === 'dropped');
}
