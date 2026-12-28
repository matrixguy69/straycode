import { questions, site, steps } from "./content";
import { Timer } from "./Timer";

export function App() {
  return (
    <>
      <header className="bar">
        <a href="#top" className="logo">
          {site.name}
        </a>
        <nav>
          <a href="#how">How it works</a>
          <a href="#questions">Questions</a>
        </nav>
      </header>

      <main id="top">
        <div className="hero">
          <div>
            <h1>{site.headline}</h1>
            <p>{site.intro}</p>
          </div>
          <Timer />
        </div>

        <section id="how">
          <h2>How it works</h2>
          <ol className="steps">
            {steps.map((step) => (
              <li key={step.title}>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="questions">
          <h2>Questions</h2>
          {questions.map(({ q, a }) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </section>
      </main>

      <footer>{site.name} runs in your browser and nowhere else.</footer>
    </>
  );
}
