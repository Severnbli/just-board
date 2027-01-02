package main

import (
	"just-board/internal/board"
	"syscall/js"
)

func number(v js.Value, key string) float64 { return v.Get(key).Float() }
func figure(v js.Value) board.Figure {
	width := number(v, "size")
	height := width
	if v.Get("type").String() == "text" {
		height = number(v, "height")
	}
	return board.Figure{X: number(v, "x"), Y: number(v, "y"), Width: width, Height: height}
}

func main() {
	api := js.Global().Get("Object").New()
	api.Set("bounds", js.FuncOf(func(_ js.Value, args []js.Value) any {
		items := args[0]
		figures := make([]board.Figure, 0, items.Length())
		for i := 0; i < items.Length(); i++ {
			v := items.Index(i)
			if v.Get("type").String() != "link" {
				figures = append(figures, figure(v))
			}
		}
		b := board.Measure(figures)
		return map[string]any{"left": b.Left, "top": b.Top, "width": b.Width, "height": b.Height, "smallest": b.Smallest}
	}))
	api.Set("resize", js.FuncOf(func(_ js.Value, args []js.Value) any {
		v, positions, selected := args[0], args[1], args[2]
		b := board.Bounds{Left: number(v, "left"), Top: number(v, "top"), Width: number(v, "width"), Height: number(v, "height"), Smallest: number(v, "smallest")}
		for i := 0; i < selected.Length(); i++ {
			shape := selected.Index(i)
			if shape.Get("type").String() == "link" {
				continue
			}
			f := b.Resize(figure(positions.Index(i)), args[3].Float())
			shape.Set("x", f.X)
			shape.Set("y", f.Y)
			shape.Set("size", f.Width)
			if shape.Get("type").String() == "text" {
				shape.Set("height", f.Height)
			}
		}
		return nil
	}))
	api.Set("border", js.FuncOf(func(_ js.Value, args []js.Value) any {
		x, y := board.Border(args[0].Float(), args[1].Float(), args[2].Bool())
		return map[string]any{"x": x, "y": y}
	}))
	var history board.History
	api.Set("record", js.FuncOf(func(_ js.Value, args []js.Value) any {
		history.Record(args[0].String())
		return map[string]any{"undo": history.CanUndo(), "redo": history.CanRedo()}
	}))
	api.Set("step", js.FuncOf(func(_ js.Value, args []js.Value) any {
		return history.Step(args[0].Int())
	}))
	js.Global().Set("boardCore", api)
	select {}
}
