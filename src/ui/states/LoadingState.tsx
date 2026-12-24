type LoadingStateProps = {
  label?: string;
};

export function LoadingState({ label = "Загрузка" }: LoadingStateProps) {
  return (
    <div className="state-card" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
