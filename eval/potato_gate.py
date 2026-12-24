"""Adds the "is it a potato at all" score to the tuber model as a second output, `other`. The rot answer stays bit for bit the same.
Four middle layers of the model are averaged over the photo and weighed by a small linear layer (weights: potato_gate.npz).

Usage: python eval/potato_gate.py <in.onnx> <out.onnx>
"""
import sys
from pathlib import Path
import numpy as np, onnx, onnxruntime as ort
from onnx import TensorProto, helper, numpy_helper

LAYERS = ['add_4', 'add_5', 'add_6', 'add_7']
z = np.load(Path(__file__).with_name('potato_gate.npz')); model = onnx.load(sys.argv[1]); g = model.graph
const = lambda name, v: g.initializer.append(numpy_helper.from_array(v, name))
const('gate_axes', np.array([0, 2, 3], np.int64)); const('gate_mean', z['mu'].astype(np.float32)); const('gate_sd', z['sd'].astype(np.float32))
const('gate_low', np.float32(-8)); const('gate_high', np.float32(8)); const('gate_w', z['t'][:-1].astype(np.float32)[:, None]); const('gate_b', z['t'][-1:].astype(np.float32)); const('gate_shape', np.array([1, -1], np.int64))
add = lambda op, inputs, out, **k: g.node.append(helper.make_node(op, inputs, [out], **k))
for a in LAYERS: add('ReduceMean', [a, 'gate_axes'], 'gate_' + a, keepdims=0)
add('Concat', ['gate_' + a for a in LAYERS], 'gate_f', axis=0); add('Sub', ['gate_f', 'gate_mean'], 'gate_c'); add('Div', ['gate_c', 'gate_sd'], 'gate_s')
add('Clip', ['gate_s', 'gate_low', 'gate_high'], 'gate_k'); add('Reshape', ['gate_k', 'gate_shape'], 'gate_r'); add('MatMul', ['gate_r', 'gate_w'], 'gate_m'); add('Add', ['gate_m', 'gate_b'], 'other')
g.output.append(helper.make_tensor_value_info('other', TensorProto.FLOAT, [1, 1]))
onnx.checker.check_model(model); onnx.save(model, sys.argv[2])
x = {'photo': np.random.default_rng(0).uniform(0, 255, (1, 448, 448, 3)).astype(np.float32)}
a, b = ort.InferenceSession(sys.argv[1]).run(None, x)[0], ort.InferenceSession(sys.argv[2]).run(None, x)
print('ответ про гниль изменился на', np.abs(a - b[0]).max(), '| other', b[1].ravel())
