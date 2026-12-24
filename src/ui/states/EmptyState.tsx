import type { ReactNode } from "react";

type EmptyStateProps = {
  title: string;
  description: string;
  action?: ReactNode;
};

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <section className="state-card" aria-labelledby="empty-state-title">
      <h1 id="empty-state-title">{title}</h1>
      <p>{description}</p>
      {action}
    </section>
  );
}
