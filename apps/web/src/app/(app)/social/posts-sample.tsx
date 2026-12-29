const ROWS = ["first", "second", "third"];

/** The shape of the posts, for Skullet to draw while they load. */
export function PostsSample() {
  return (
    <ul className="so-posts">
      {ROWS.map((row) => (
        <li className="so-post" key={row}>
          <p className="so-post-head">
            <strong>Tue 5 Jan 2027, 09:00</strong>
          </p>
          <p className="so-post-text">
            The words of a post, about as long as people write them.
          </p>
          <p className="so-post-text">Where it goes</p>
        </li>
      ))}
    </ul>
  );
}
