# Alcubierre drive: how it works and what's next

A static page on GitHub Pages: three.js, one canvas, a small panel. You walk around in first person and choose the speed of light, like in [Lightspeed](https://github.com/1danielcoelho/Lightspeed), and light is followed ray by ray, like in [Wormhole](https://github.com/1danielcoelho/Wormhole).

## The warp bubble

[Alcubierre's metric](https://arxiv.org/abs/gr-qc/0009013) (1994) is `ds² = -dt² + (dx - v f(r) dt)² + dy² + dz²`, in units where light has speed 1. `r` is the distance from the middle of the bubble, `v` its speed, and `f` goes from 1 around the ship to 0 outside. Space around the ship moves along with it, so the ship never outruns light where it is, however fast it gets there.

- **Spacetime is only curved in the wall.** Alcubierre's `f` is made of tanh and only gets close to 1 and 0. Here it is a polynomial that gets there exactly, so light goes straight everywhere but in the wall.
- **Starting and stopping:** `v` can be any function of time. Here it goes up smoothly, stays, and goes down again.
- **No effect on clocks:** the ship's clocks run like those on the street, and nobody on board feels anything.
- **Not possible as far as we know:** it needs matter with negative energy, two of them could be used to travel into the past, and faster than light, nothing on board could steer or stop the bubble.

## The core idea

Each pixel follows one ray backwards in time. The metric gives light the frequency `w = |p| + v f p.x` per time on the street, with `p` its wave vector. So Hamilton's equations are just

    x' = p / |p| + v f (1, 0, 0)        p' = -v p.x grad f

Light gets carried along by space, and `|p|` is the frequency for observers who go along with space. The Doppler factor is one division at the end.

A ray goes through three kinds of places, one per round of a single loop in `shader.js`:

- **Outside,** it's a straight line. While the ship's speed is constant, one equation tells when the ray meets the bubble. While it changes, the ray goes on by as much as is safe.
- **In the wall,** Runge-Kutta steps, relative to the bubble.
- **Around the ship,** it's a straight line relative to the ship, at any speed.

Rays also carry the time, so clocks and the ship appear as they were when their light left. The last 8 trips are remembered for that.

Your own motion is a Lorentz transform at the start of each ray, as in Lightspeed. It is relative to space around you, so it's the same on the ship.

## Getting on and off

There is only one player, who can be anywhere. Whoever stands still relative to the space around them is carried along with `v f(r)`, as anything that falls freely is. So `player.js` moves you by that much on top of your own steps, measured at your eyes, which keeps the view exact.

- **On the ship,** `f` is 1 and you stay on deck.
- **If you step off on the way,** the bubble leaves you behind within a few metres, at rest on the street.
- **How you step off matters.** The wall changes your speed by `-v p.x grad f`, as it does with light. Straight to the side that is nothing. A bit forward, and it throws you to the side: in free fall at 2c, someone who leaves at 0.3c to the side and 0.1c forward ends up at 0.6c to the side. A bit backward, and it slows you down. In the app it's less, because air slows you down before and after the wall, but not in it.
- **If you stand in the way,** the front of the bubble takes you along. Faster than light you can't get out at the front, only at the sides, below and at the back.
- **Ramps** lead to platforms that are just outside the bubble. The gangway from there is pulled in before the ship leaves: nothing that is fixed to the street can be in the wall of a fast bubble, as it would have to outrun light there. It moves at no more than half the speed of light.
- Your eyes on deck are exactly at the height of the middle, so looking straight ahead stays straight ahead at any speed.
- You slow down in front of railings and walls. With slow light, stopping dead would make the whole view jump.

Colors are full spectra, taken from Lightspeed: `spectrum.js` has a table of what each material looks like at each Doppler factor. Brightness scales with its fourth power.

## Things to see

- **On board:** straight ahead, frequencies are `1 + v` times higher. Behind you they are `1 - v` times as high, so everything there goes black around light speed. That's not a hole: the light is only too red and faint to see. To the side, the change from one to the other is a rainbow.
- **In the middle:** well above light speed, nothing announces the ship. Once it has passed you see it twice: flying away, and as a black disc that goes *back* to where it came from. At first you may even still see it parked at A, until the disc gets there and covers it. (Just above light speed, the light from its departure can still win the race, as the ship needs time to speed up.)
- **Where it stops:** the ship is there before you see it. Then it appears out of a knot of squeezed street, while the black disc leaves.
- **Slower than light,** the bubble is a lens: things behind it are bent around it.
- **Stepping off:** you see the bubble go on without you.
- **Clocks:** they are Lightspeed's. The red hand goes around once per second, and the black one moves by one mark each time. A clock that is 10 m further away is one second behind if light goes at 10 m/s. When light is slower than about 7 m/s, the motors can't keep up. All clocks here slow down by the same amount then, so that they can be compared.
- **Real light:** the slider goes up to 299,792 km/s. The ship is then at the other end within microseconds.

## What is real and what isn't

- Right to better than 0.1%, except for a few rays that are extremely sensitive: where light goes, when it left, and its Doppler factor.
- The bubble flies just above the street because nothing that stands still can be in its wall: faster than light, it would have to outrun light there.
- Going through the wall would tear you apart, as space moves at different speeds at your head and your feet. Here you just move like a point at your eyes would.
- That point falls freely in the wall, but never faster than 20 m/s or 95% of light speed. In front of a fast ship there would be no end to it. Elsewhere in the air you can steer a little, and air slows you down.
- The street has no grip on you in the bubble: if it catches you there, you slide along with space, even faster than light.
- The sun and the sky light the ship as if it were parked. On the way, that light would be shifted and come from a different direction.
- The bubble bends sunlight too, which should make bright and dark patches on the street. Here the ship just has a normal shadow.
- Light and dust that pile up at the front of a fast bubble would hit whatever is in front of it when it stops ([McMonigal, Lewis and O'Byrne, 2012](https://arxiv.org/abs/1202.5708)). Only the light that you would see is here.
- Gravity on the ship and in the wall is made up. You would be weightless.
- Light that is redshifted by more than 512 times counts as black.
- If you change the speed of light, the ship keeps its speed in m/s, also in the past. The clocks and a new thickness of the wall also change the past.

## Checks

- `test/reference.js` follows light with the geodesic equation in four dimensions, with numerical derivatives of the metric. It shares only the motion of the ship and the gangway, the shape `f` and the sizes of all things with the app.
- `npm test` checks it against `1 + v` and `1 - v`, which [Clark, Hiscock and Larson](https://arxiv.org/abs/gr-qc/9907019) (1999) found, compares how the wall throws you with free fall from the metric, and checks the ship's motion, colors, collisions, and getting on and off.
- `npm run check` compares the shader with it in 15 situations, three of them in the wall: what each ray hits, where and when, and its Doppler factor.
- Not covered: sunlight and shadows.

## Next

- **Sound,** as in Lightspeed: it would travel with the light, so you'd hear the ship when you see it.
- **A blog post,** which "What's this?" should link to.
- **Sunlight through the bubble,** see above.
