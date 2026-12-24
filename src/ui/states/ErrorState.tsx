type ErrorStateProps = {
  title?: string;
  description: string;
  onRetry?: () => void;
};

export function ErrorState({ title = "Не удалось загрузить данные", description, onRetry }: ErrorStateProps) {
  return (
    <section className="state-card state-card--error" role="alert">
      <h2>{title}</h2>
      <p>{description}</p>
      {onRetry ? (
        <button className="button button--secondary" type="button" onClick={onRetry}>
          Повторить
        </button>
      ) : null}
    </section>
  );
}
