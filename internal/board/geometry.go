package board

import "math"

type Figure struct {
	X, Y, Width, Height float64
}

type Bounds struct {
	Left, Top, Width, Height, Smallest float64
}

func Measure(figures []Figure) Bounds {
	left, top, right, bottom, smallest := math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1), math.Inf(1)
	for _, f := range figures {
		left = min(left, f.X)
		top = min(top, f.Y)
		right = max(right, f.X+f.Width)
		bottom = max(bottom, f.Y+f.Height)
		smallest = min(smallest, f.Width, f.Height)
	}
	return Bounds{left, top, right - left, bottom - top, smallest}
}

func (b Bounds) Resize(f Figure, scale float64) Figure {
	scale = max(24/b.Smallest, scale)
	x, y := b.Left+b.Width/2, b.Top+b.Height/2
	return Figure{x + (f.X-x)*scale, y + (f.Y-y)*scale, f.Width * scale, f.Height * scale}
}

func Border(x, y float64, circle bool) (float64, float64) {
	dx, dy := x-.5, y-.5
	distance := max(math.Abs(dx), math.Abs(dy))
	if circle {
		distance = math.Hypot(dx, dy)
	}
	if distance == 0 {
		return 1, .5
	}
	return .5 + dx/(2*distance), .5 + dy/(2*distance)
}
