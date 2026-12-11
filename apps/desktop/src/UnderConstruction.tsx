import { CONSTRUCTION, type Feature } from "./construction";

/** The screen in place of a feature Rift cannot show working yet. */
export function UnderConstruction(props: { feature: Feature }) {
  const name = () => CONSTRUCTION[props.feature];
  return (
    <section class="stage construction" aria-label={`${name()}: under construction`}>
      <div class="stage-body">
        <span class="third">
          <b>Under construction</b>
        </span>
        <h1 class="stage-title">{name()}</h1>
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
        <span>{CONSTRUCTION[props.feature]}</span>
      </span>
    </p>
  );
}
