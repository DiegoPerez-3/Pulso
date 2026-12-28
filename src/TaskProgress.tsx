export default function TaskProgress({ done, total }: { done: number; total: number }) {
  const fraction = total ? done / total : 0;
  return (
    <span className="project-task-ratio" aria-label={`${done} de ${total} tareas hechas`}>
      <span className="index-progress-track" aria-hidden="true">
        <span data-fraction={fraction} style={{ transform: `scaleX(${fraction})` }} />
      </span>
      <span>
        {done} / {total}
      </span>
    </span>
  );
}
