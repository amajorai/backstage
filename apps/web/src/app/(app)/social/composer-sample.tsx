import "./composer.css";

/** The shape of the form, for Skullet to draw while it loads. */
export function ComposerSample() {
  return (
    <div className="so-form">
      <section className="ac-card so-field">
        <h2 className="bh-display bh-h3">Where it goes</h2>
        <p className="ac-card-body">The accounts you linked</p>
      </section>
      <section className="ac-card so-field">
        <h2 className="bh-display bh-h3">Picture or video</h2>
        <p className="ac-card-body">
          A video Backstage exported, or a picture.
        </p>
      </section>
      <section className="ac-card so-field">
        <h2 className="bh-display bh-h3">Caption</h2>
        <p className="ac-card-body">The words of the post</p>
      </section>
    </div>
  );
}
