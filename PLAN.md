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

## The shockwave

In front of a ship that is faster than light, light that goes the same way gets stuck in the wall, where `v (1 - f) = 1`. The longer it is stuck, the more its frequency grows: at 2c it doubles every 0.03 s, or every 0.3 m of light travel. A picture of a single moment can't show how it comes out, as that only takes a few ms. So `shockwave.js` finds the whole wavefront first, and `shader.js` adds its light.

- **A cone, then a burst.** Stuck light slowly drifts away from the path and leaks out to the side, at the angle `cos a = 1 / v`. That's a cone, as with a sonic boom ([Natário, 2002](https://arxiv.org/abs/gr-qc/0110086) found this Mach cone, and that the blueshift has no limit there). What is still stuck when the ship gets slower than light gets away forwards, all at once.
- **When and which way:** follow rays that are just about to leak out until they are free, about 50 to 100 in all. Near A, where the wave starts, go back along the path step by step until there is none. Anywhere else is between two rays. Near A they cross and focus the light, as with a jet that speeds up. There it's up to three times as bright, and what arrives is added up.
- **How much light:** look back from a point on each ray, at many moments and directions around where most of the light is. That is only a few cm and about 1 degree wide, more so when the ship is barely faster than light. From there on it spreads out like neighboring rays do. Only light that is blueshifted by more than 3 counts. Most of the visible part is the heat of the street and the sky, blueshifted 10 to 100 times.
- **Its color** is a power law, `wavelength^-1.77`, a bit bluer than daylight: there is about `D^-3.2` as much light that is shifted by more than `D`.
- **On the street,** the map says when the wave got to what a ray hits, and how much light it brought. Things on the street throw shadows in it.
- **In your eyes** it's a point that is far too bright. The glare around it is the scattering in a normal eye (CIE 146:2002, Equations for Disability Glare), so no pass for bloom is needed.
- **Eyes add up light** for about 0.05 s, so that's how long everything the wave lights up takes to fade.
- **Only with slow light** is it this bright. The time it takes gets shorter with faster light, and the visible light gets less in the same way.

It takes a few seconds to calculate, so a worker does it in the background as soon as the speeds or the wall change.

## Things to see

- **On board:** straight ahead, frequencies are `1 + v` times higher. Behind you they are `1 - v` times as high, so everything there goes black around light speed. That's not a hole: the light is only too red and faint to see. To the side, the change from one to the other is a rainbow.
- **In the middle:** well above light speed, nothing announces the ship. Once it has passed you see it twice: flying away, and as a black disc that goes *back* to where it came from. At first you may even still see it parked at A, until the disc gets there and covers it. (Just above light speed, the light from its departure can still win the race, as the ship needs time to speed up.)
- **Where it stops:** the ship is there before you see it. Then it appears out of a knot of squeezed street, while the black disc leaves.
- **Slower than light,** the bubble is a lens: things behind it are bent around it.
- **Stepping off:** you see the bubble go on without you.
- **The shockwave:** a flash when the ship shows up, wherever you are. Then you see its light run along the street and up the houses. After the ship has passed, it goes back towards A right next to the black disc, as both are seen later the further away they are. At A there is no flash and the light on the street is very faint, and on board there is hardly any.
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
- The dust that piles up at the front of a fast bubble would hit whatever is in front of it when it stops ([McMonigal, Lewis and O'Byrne, 2012](https://arxiv.org/abs/1202.5708)). So would the X-rays and gamma rays of the shockwave, which have far more energy than its visible light, and in theory no limit. Here you only see a flash.
- Gravity on the ship and in the wall is made up. You would be weightless.
- Light that is redshifted by more than 512 times counts as black.
- The shockwave's light doesn't bounce from one surface to the next, so its shadows are too dark. It's taken to be the same all around the path. Only it is added up over 0.05 s, not the rest of the picture, and only that of the last two trips is shown.
- The glare is for young eyes that aren't light in color. Older or lighter ones scatter more.
- If you change the speed of light, the ship keeps its speed in m/s, also in the past. The clocks and a new thickness of the wall also change the past.

## Checks

- `test/reference.js` follows light with the geodesic equation in four dimensions, with numerical derivatives of the metric. It shares only the motion of the ship and the gangway, the shape `f` and the sizes of all things with the app.
- `npm test` checks it against `1 + v` and `1 - v`, which [Clark, Hiscock and Larson](https://arxiv.org/abs/gr-qc/9907019) (1999) found, compares how the wall throws you with free fall from the metric, and checks the ship's motion, colors, collisions, and getting on and off.
- `npm run check` compares the shader with it in 16 situations, three of them in the wall: what each ray hits, where and when, and its Doppler factor.
- The reference also finds light that is blueshifted by more than 20 times where and when the shockwave should arrive, and none before.
- The amount of light in the shockwave was compared with a separate tracer that follows about a million random rays forward through the bubble, at 1.1c to 5c, with thin and thick walls and long and short ramps. Along the way it's right to about 15%, and so is where it starts near A. Far beyond B there were too few random rays to tell. `npm test` compares some of these numbers. Its color is right to about 12%.
- Not covered: sunlight and shadows, and the shockwave inside the bubble, where it's left out.

## Next

- **Sound,** as in Lightspeed: it would travel with the light, so you'd hear the ship when you see it.
- **Sunlight through the bubble,** see above.
