import { useEffect, useState } from "react";

type User = {
  id: number;
  name: string;
  email: string;
};

const API_URL = "https://jsonplaceholder.typicode.com/users";
const DEBOUNCE_MS = 3000;

function UserAvatar({ user }: { user: User }) {
  return (
    <img
      src={`https://i.pravatar.cc/${String(user.id)}00`}
      width={75}
      height={75}
      alt={user.name}
    />
  );
}

function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(value);
    }, delay);

    return () => {
      clearTimeout(t);
    };
  }, [value, delay]);

  return debounced;
}

function useUserSearch(query: string) {
  const [results, setResults] = useState<User[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [resultsFor, setResultsFor] = useState("");

  const q = query.trim();

  const isLoading = q !== "" && q !== resultsFor;

  useEffect(() => {
    // An empty box shows no results (see the return below), so there's
    // nothing to reset here: setState at the top of an effect renders twice.
    if (!q) return;

    const controller = new AbortController();

    void (async () => {
      try {
        const resp = await fetch(`${API_URL}?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });

        if (!resp.ok) throw new Error("Request failed.");

        const data = (await resp.json()) as User[];
        const lower = q.toLowerCase();

        setResults(data.filter((u) => u.name.toLowerCase().includes(lower)));
        setResultsFor(q);
        setError(null);
      } catch (err) {
        if (controller.signal.aborted) return;

        setError(err instanceof Error ? err.message : "Unknown error");

        setResults([]);
        setResultsFor(q);
      }
    })();

    return () => {
      controller.abort();
    };
  }, [q]);

  if (!q) return { results: [], isLoading: false, error: null };
  return { results, isLoading, error: isLoading ? null : error };
}

function Search() {
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounce(query, DEBOUNCE_MS);
  const { results, error, isLoading } = useUserSearch(debouncedQuery);

  const isTyping = query.trim() !== debouncedQuery.trim();
  const showLoading = isLoading || isTyping;

  const onChangeHandler = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = e.target;
    setQuery(value);
  };

  return (
    <>
      <div>
        <label htmlFor="user-search"> Search users: </label>
        <input
          value={query}
          placeholder="Search by name"
          id="user-search"
          autoComplete="off"
          onChange={onChangeHandler}
          type="search"
        />
      </div>

      <div aria-live="polite">
        {showLoading && <p>Searching...</p>}
        {!showLoading && !error && query.trim() && results.length === 0 && (
          <p>No data found</p>
        )}
        {!showLoading && results.length > 0 && (
          <p>
            {results.length} {results.length === 1 ? "user" : "users"} found
          </p>
        )}
      </div>

      {error && <p role="alert">{error}</p>}

      {results.length > 0 && (
        <ul>
          {results.map((u) => (
            <li key={u.id}>
              <UserAvatar user={u} /> {u.name} ({u.email})
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default Search;
