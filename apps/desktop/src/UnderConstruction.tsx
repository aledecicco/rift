import { CONSTRUCTION, type Feature } from "./construction";

/** The screen in place of a feature Rift cannot show working yet. */
export function UnderConstruction(props: { feature: Feature }) {
  const feature = () => CONSTRUCTION[props.feature];
  return (
    <section class="stage construction" aria-label={`${feature().name}: under construction`}>
      <div class="stage-body">
        <span class="third">
          <b>Under construction</b>
          <span>Not open yet</span>
        </span>
        <h1 class="stage-title">{feature().name}</h1>
        <p>{feature().what}</p>
      </div>
    </section>
  );
}

/** The same, as one line inside a page, for a feature that is a part of it. */
export function ConstructionNote(props: { feature: Feature }) {
  return (
    <p class="construction-note">
      <span class="third">
        <b>Under construction</b>
        <span>{CONSTRUCTION[props.feature].name}</span>
      </span>
    </p>
  );
}
