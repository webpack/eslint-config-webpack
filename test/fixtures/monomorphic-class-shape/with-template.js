class Template {
	constructor() {
		this.fromTemplate = 1;
	}
}

class WithTemplate {}

WithTemplate.Template = class extends Template {
	constructor() {
		super();
		this.fromInner = 1;
	}
};

class WithStatic {
	static Inner = class {
		constructor() {
			this.fromStatic = 1;
		}
	};
}

module.exports = WithTemplate;
module.exports.WithStatic = WithStatic;
