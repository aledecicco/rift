Riot Web API responses for the server's tests, written to the field names of
the community schema (mingweisamuel.com/riotapi-schema). Names and PUUIDs are
made up. Replace them with recorded responses once a key is at hand, keeping
the same made-up identities.

`ranked-<n>.json` and `ranked-<n>-timeline.json` are three ranked solo games on 16.23 with
Ahri mid (participant 1): two wins on Electrocute maxing Q then E, one loss on Comet. Game 4
is a remake. They feed the crawler's tests.

The timelines have a frame every minute like match-v5's, with made-up participant frames: CS
grows from 90 seconds in at a steady rate per player, and Ahri farms 7, 8 and 6 CS a minute in
games 1 to 3. Each event sits in the frame of the minute it happened in.
