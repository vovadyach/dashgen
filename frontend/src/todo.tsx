import { useState } from "react";

type Todo = {
  id: string;
  title: string;
  done: boolean;
};

type Filter = "all" | "active" | "done";
const FILTERS: Filter[] = ["all", "active", "done"];

function Todo() {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const addTodo = (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const title = text.trim();
    if (!title) return;

    setTodos((prev) => [
      ...prev,
      { id: crypto.randomUUID(), title, done: false },
    ]);
    setText("");
  };

  const toggleTodo = (id: string) => {
    setTodos((prev) =>
      prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
    );
  };

  const removeTodo = (id: string) => {
    setTodos((prev) => prev.filter((t) => t.id !== id));
  };

  const remaining = todos.filter((t) => !t.done).length;

  const visible = todos.filter((t) =>
    filter === "all" ? true : filter === "done" ? t.done : !t.done,
  );

  return (
    <>
      <form onSubmit={addTodo} className="section">
        <label htmlFor="add-todo">Add Todo: </label>
        <input
          id="add-todo"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
          }}
          autoComplete="off"
          type="text"
          placeholder="Add todo"
        />
        <button type="submit">Add</button>
      </form>

      <div className="section">
        {FILTERS.map((f) => (
          <button
            key={f}
            onClick={() => {
              setFilter(f);
            }}
            aria-pressed={filter === f}
          >
            {f}
          </button>
        ))}
      </div>

      {todos.length > 0 && (
        <ul>
          {visible.map((t) => (
            <li key={t.id}>
              <label>
                <input
                  type="checkbox"
                  onChange={() => {
                    toggleTodo(t.id);
                  }}
                  checked={t.done}
                />
                <span
                  style={{ textDecoration: t.done ? "line-through" : "none" }}
                >
                  {t.title}
                </span>
              </label>
              <button
                className="btn btn-info"
                aria-label={`Remove ${t.title}`}
                onClick={() => {
                  removeTodo(t.id);
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <p>{remaining} left</p>
    </>
  );
}

export default Todo;
